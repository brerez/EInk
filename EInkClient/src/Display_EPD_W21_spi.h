#ifndef _DISPLAY_EPD_W21_SPI_
#define _DISPLAY_EPD_W21_SPI_
#include "Arduino.h"

//ESP32 GPIO Pin Definitions
//SCK--GPIO18(SCLK)
//SDIN---GPIO23(MOSI)
//MISO---GPIO19
#define BUSY_PIN    38  
#define RST_PIN     45  
#define DC_PIN      48  
#define CS_PIN      10  

#define isEPD_W21_BUSY digitalRead(BUSY_PIN)  //BUSY
#define EPD_W21_RST_0 digitalWrite(RST_PIN,LOW)  //RES
#define EPD_W21_RST_1 digitalWrite(RST_PIN,HIGH)
#define EPD_W21_DC_0  digitalWrite(DC_PIN,LOW) //DC
#define EPD_W21_DC_1  digitalWrite(DC_PIN,HIGH)
#define EPD_W21_CS_0 digitalWrite(CS_PIN,LOW) //CS
#define EPD_W21_CS_1 digitalWrite(CS_PIN,HIGH)


void SPI_Write(unsigned char value);
void EPD_W21_WriteDATA(unsigned char datas);
void EPD_W21_WriteCMD(unsigned char command);


#endif 
