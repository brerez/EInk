#include <SPI.h>
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <PNGdec.h>
#include "Display_EPD_W21_spi.h"
#include "Display_EPD_W21.h"
#include "Ap_29demo.h"
#include "font8x8.h"

#define SCK_PIN  12
#define MOSI_PIN 11
#define MISO_PIN -1
#define POWER_PIN 47
#define BATTERY_PIN 9

// WiFi Config
const char* AP_SSID = "epaperTemp";
const char* AP_PASS = "epaperTemp";
const char* IMAGE_URL = "http://172.15.0.152:3000/index.php";

float getBatteryVoltage() {
    // 12-bit ADC (0-4095), 3.3V reference
    int raw = analogRead(BATTERY_PIN);
    return (raw / 4095.0) * 3.3 * 1.769388;
}

int getBatteryPercentage(float voltage) {
    // Simple linear approximation for LiPo: 3.3V (0%) to 4.2V (100%)
    if (voltage >= 4.2) return 100;
    if (voltage <= 3.3) return 0;
    return (int)((voltage - 3.3) / (4.2 - 3.3) * 100);
}

WebServer server(80);
DNSServer dnsServer;
Preferences preferences;
PNG png;
unsigned char displayBuffer[ALLSCREEN_BYTES];

// Custom color definitions for buffer writing
// PIC_display uses Color_get which maps: 0x00->white, 0x01->yellow, 0x02->red, 0x03->black
#define PIX_WHITE  0x00
#define PIX_YELLOW 0x01
#define PIX_RED    0x02
#define PIX_BLACK  0x03

// Display functions
void clearBuffer(unsigned char color) {
    unsigned char val = 0;
    switch(color) {
        case PIX_WHITE: val = 0x00; break;
        case PIX_YELLOW: val = 0x55; break;
        case PIX_RED: val = 0xAA; break;
        case PIX_BLACK: val = 0xFF; break;
    }
    memset(displayBuffer, val, ALLSCREEN_BYTES);
}

void setPixel(int x, int y, unsigned char color) {
    if (x < 0 || x >= Source_BITS || y < 0 || y >= Gate_BITS) return;
    
    int byteIdx = (y * Source_BITS + x) / 4;
    int bitShift = (3 - (x % 4)) * 2;
    
    // Clear the 2 bits and set new color
    displayBuffer[byteIdx] &= ~(0x03 << bitShift);
    displayBuffer[byteIdx] |= (color << bitShift);
}

void drawChar(int x, int y, char c, unsigned char color, int scale = 1) {
    if (c < 32 || c > 126) return;
    const unsigned char* bitmap = font8x8[c - 32];
    for (int i = 0; i < 8; i++) {
        for (int j = 0; j < 8; j++) {
            if (bitmap[i] & (1 << (7 - j))) {
                for (int sx = 0; sx < scale; sx++) {
                    for (int sy = 0; sy < scale; sy++) {
                        setPixel(x + j * scale + sx, y + i * scale + sy, color);
                    }
                }
            }
        }
    }
}

void drawText(int x, int y, const char* text, unsigned char color, int scale = 1) {
    while (*text) {
        drawChar(x, y, *text, color, scale);
        x += 8 * scale;
        text++;
    }
}

// PNG Callback
// Callback for PNG decoding
int pngDrawCallback(PNGDRAW *pDraw) {
    uint16_t lineBuffer[648]; // Match Source_BITS
    PNG *pPng = (PNG *)pDraw->pUser;
    pPng->getLineAsRGB565(pDraw, lineBuffer, PNG_RGB565_LITTLE_ENDIAN, 0xffffffff);
    
    for (int x = 0; x < pDraw->iWidth; x++) {
        uint16_t rgb = lineBuffer[x];
        // RGB565: RRRRR GGGGGG BBBBB
        int r = ((rgb >> 11) & 0x1F) << 3;
        int g = ((rgb >> 5) & 0x3F) << 2;
        int b = (rgb & 0x1F) << 3;
        
        // Find nearest color (Squared distance is faster)
        // White: 255,255,255 | Yellow: 255,255,0 | Red: 255,0,0 | Black: 0,0,0
        long d_white = sq(r-255) + sq(g-255) + sq(b-255);
        long d_yellow = sq(r-255) + sq(g-255) + sq(b-0);
        long d_red = sq(r-255) + sq(g-0) + sq(b-0);
        long d_black = sq(r-0) + sq(g-0) + sq(b-0);
        
        unsigned char color = PIX_WHITE;
        long min_d = d_white;
        
        if (d_yellow < min_d) { min_d = d_yellow; color = PIX_YELLOW; }
        if (d_red < min_d) { min_d = d_red; color = PIX_RED; }
        if (d_black < min_d) { min_d = d_black; color = PIX_BLACK; }
        
        setPixel(x, pDraw->y, color);
    }
    return 1;
}

void fetchAndDisplayImage() {
    float vbatt = getBatteryVoltage();
    int pbatt = getBatteryPercentage(vbatt);
    char urlWithQuery[256];
    snprintf(urlWithQuery, sizeof(urlWithQuery), "%s?v=%.2f&p=%d", IMAGE_URL, vbatt, pbatt);
    Serial.printf("Fetching: %s\n", urlWithQuery);

    HTTPClient http;
    const char* headerKeys[] = {"X-Sleep-Seconds", "X-Update-Mode", "Timestamp"};
    http.collectHeaders(headerKeys, 3);
    
    http.begin(urlWithQuery);
    int httpCode = http.POST("");
    
    int sleepSeconds = 3600; // Default 1 hour
    int updateMode = 1;      // Default Full
    
    if (httpCode == HTTP_CODE_OK) {
        if (http.hasHeader("X-Sleep-Seconds")) sleepSeconds = http.header("X-Sleep-Seconds").toInt();
        if (http.hasHeader("X-Update-Mode")) updateMode = http.header("X-Update-Mode").toInt();
        if (http.hasHeader("Timestamp")) Serial.printf("Server Time: %s\n", http.header("Timestamp").c_str());
        
        Serial.printf("Next Sleep: %d s, Mode: %s\n", sleepSeconds, updateMode == 1 ? "Full" : "Fast");
        
        // Save mode for next boot if needed, but we'll use it immediately for this update
        preferences.begin("epaper", false);
        preferences.putInt("mode", updateMode);
        preferences.end();

        int len = http.getSize();
        if (len <= 0) return;
        
        uint8_t* buff = (uint8_t*)malloc(len);
        if (buff) {
            WiFiClient* stream = http.getStreamPtr();
            int readBytes = 0;
            unsigned long start = millis();
            while (readBytes < len && millis() - start < 15000) {
                if (stream->available()) buff[readBytes++] = stream->read();
            }
            
            clearBuffer(PIX_WHITE);
            
            PNG *localPng = new PNG();
            int rc = localPng->openRAM(buff, len, pngDrawCallback);
            if (rc == PNG_SUCCESS) {
                if (localPng->getWidth() <= Source_BITS && localPng->getHeight() <= Gate_BITS) {
                    localPng->decode(localPng, 0);
                    localPng->close();
                    
                    if (updateMode == 0) EPD_init_Fast();
                    else EPD_init();
                    
                    PIC_display(displayBuffer);
                    EPD_sleep();
                }
            }
            delete localPng;
            free(buff);
        }
    }
    http.end();
    
    // Perform Deep Sleep
    Serial.printf("Entering deep sleep for %d seconds...\n", sleepSeconds);
    digitalWrite(POWER_PIN, LOW);
    ESP.deepSleep((uint64_t)sleepSeconds * 1000000ULL);
}

void handleRoot() {
    String html = "<html><body><h1>WiFi Config</h1><form action='/save' method='POST'>";
    html += "SSID: <input type='text' name='ssid'><br>";
    html += "Pass: <input type='password' name='pass'><br>";
    html += "<input type='submit' value='Save'></form><h3>Networks:</h3><ul>";
    
    int n = WiFi.scanNetworks();
    for (int i = 0; i < n; ++i) {
        html += "<li>" + WiFi.SSID(i) + " (" + WiFi.RSSI(i) + ")</li>";
    }
    html += "</ul></body></html>";
    server.send(200, "text/html", html);
}

void handleSave() {
    String ssid = server.arg("ssid");
    String pass = server.arg("pass");
    preferences.begin("wifi", false);
    preferences.putString("ssid", ssid);
    preferences.putString("pass", pass);
    preferences.end();
    server.send(200, "text/html", "Saved. Restarting...");
    delay(2000);
    ESP.restart();
}

void startConfigPortal() {
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASS);
    
    IPAddress myIP = WiFi.softAPIP();
    Serial.print("AP IP address: ");
    Serial.println(myIP);
    
    dnsServer.start(53, "*", myIP);
    server.on("/", handleRoot);
    server.on("/save", HTTP_POST, handleSave);
    server.onNotFound([]() {
        server.sendHeader("Location", String("http://") + WiFi.softAPIP().toString(), true);
        server.send(302, "text/plain", "");
    });
    server.begin();

    // Display IP on E-Paper
    EPD_init();
    clearBuffer(PIX_WHITE);
    drawText(50, 100, "WiFi Config Mode", PIX_BLACK, 3);
    drawText(50, 150, "SSID: epaperTemp", PIX_BLACK, 2);
    drawText(50, 180, "PASS: epaperTemp", PIX_BLACK, 2);
    char ipStr[20];
    sprintf(ipStr, "IP: %s", myIP.toString().c_str());
    drawText(50, 220, ipStr, PIX_RED, 3);
    PIC_display(displayBuffer);
    EPD_sleep();
    digitalWrite(POWER_PIN, LOW);
    
    while (true) {
        dnsServer.processNextRequest();
        server.handleClient();
        delay(10);
    }
}

void setup() {
    Serial.begin(115200);
    pinMode(POWER_PIN, OUTPUT);
    digitalWrite(POWER_PIN, HIGH);
    
    pinMode(BUSY_PIN, INPUT);
    pinMode(RST_PIN, OUTPUT);
    pinMode(DC_PIN, OUTPUT);
    pinMode(CS_PIN, OUTPUT);
    
    SPI.begin(SCK_PIN, MISO_PIN, MOSI_PIN, CS_PIN);
    SPI.setFrequency(10000000);
    SPI.setDataMode(SPI_MODE0);
    SPI.setBitOrder(MSBFIRST);

    preferences.begin("wifi", true);
    String ssid = preferences.getString("ssid", "");
    String pass = preferences.getString("pass", "");
    preferences.end();

    if (ssid != "") {
        int connectAttempts = 0;
        while (WiFi.status() != WL_CONNECTED && connectAttempts < 3) {
            Serial.printf("Connecting to %s (Attempt %d/3)...\n", ssid.c_str(), connectAttempts + 1);
            WiFi.disconnect();
            delay(100);
            WiFi.begin(ssid.c_str(), pass.c_str());
            
            int retry = 0;
            while (WiFi.status() != WL_CONNECTED && retry < 40) {
                delay(500);
                Serial.print(".");
                retry++;
            }
            Serial.println("");
            connectAttempts++;
        }
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("Connected!");
        Serial.print("Local IP: ");
        Serial.println(WiFi.localIP());
        
        delay(1000); 
        fetchAndDisplayImage();
        // fetchAndDisplayImage now calls ESP.deepSleep, so we never return here
    } else {
        startConfigPortal();
    }
}

void loop() {
    // Should never be reached in normal mode (deep sleep)
    // In portal mode, this is bypassed by startConfigPortal's while(true)
    delay(1000);
}
