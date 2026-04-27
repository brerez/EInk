# EInkClient - ESP32-S3 E-Paper Weather & Info Dashboard

A powerful, low-power E-Ink client built for the **ESP32-S3** and the **GDEY0583F41 5.83" 4-color display**. It fetches dynamic PNG images from a server and manages its own power/sleep cycles based on server instructions.

## 🚀 Key Features

- **Dynamic Image Fetching**: Downloads 4-color PNGs via HTTP POST.
- **WiFi Config Portal**: Automatically starts an AP (`epaperTemp`) if no WiFi is found, allowing configuration via a web interface.
- **Deep Sleep Architecture**: Consumes minimal power by entering Deep Sleep between updates.
- **Server-Controlled Logic**: Server defines sleep duration and refresh mode (Full vs. Fast) via custom HTTP headers.
- **Battery Telemetry**: Reports battery voltage and percentage to the server in every request.
- **Advanced Color Mapping**: Uses squared-distance nearest-neighbor matching to map PNG colors to the display's White, Black, Red, and Yellow particles.

## 🛠 Hardware Configuration (ESP32-S3)

| E-Paper Pin | ESP32-S3 GPIO | Wire Color |
|-------------|---------------|------------|
| **SCK**     | 12            | Orange     |
| **MOSI**    | 11            | Brown      |
| **CS**      | 10            | Yellow     |
| **DC**      | 14            | Green      |
| **RST**     | 13            | Blue       |
| **BUSY**    | 21            | Purple     |
| **POWER**   | 47            | -          |
| **BATTERY** | 9             | -          |

## 🛰 Server Protocol

The client sends a POST request to the server with battery information:
`POST http://your-server/index.php?v=4.20&p=100`

### Expected Response
- **Body**: A PNG image (648x480 resolution recommended).
- **Custom Headers**:
    - `X-Sleep-Seconds`: Number of seconds to deep sleep (e.g., `3600`).
    - `X-Update-Mode`: `1` for Full Refresh (high quality), `0` for Fast/Partial Refresh.
    - `Timestamp`: Server Unix epoch (for logging).

## 🎨 Color Recommendations

For best results, use these exact colors in your PNGs:
- **White**: `#FFFFFF`
- **Black**: `#000000`
- **Red**: `#FF0000`
- **Yellow**: `#FFFF00`

## 📦 Building

This project is built using **PlatformIO**.

1.  Clone the repository.
2.  Open in VS Code with the PlatformIO extension.
3.  Edit `IMAGE_URL` in `GDEY0583F41_Arduino.ino` to point to your server.
4.  Run `pio run -t upload` to flash your device.

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.
