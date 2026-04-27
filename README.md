# E-Ink Dashboard Ecosystem

This repository contains a full-stack solution for a low-power E-Ink information dashboard. It consists of a specialized ESP32-S3 client and a dynamic image-generating server.

## 📁 Repository Structure

- **[EInkClient](./EInkClient)**: The ESP32-S3 firmware. It manages WiFi connectivity, fetches processed images, handles deep sleep, and reports battery telemetry.
- **[EInkServer](./EInkServer)**: *(Coming Soon)* The PHP-based web server that processes data (weather, transport, etc.) and generates the 4-color PNG images optimized for the display.

## 🔄 How it Works

1.  **Wake Up**: The `EInkClient` wakes up from Deep Sleep.
2.  **Telemetry**: It measures battery voltage and percentage.
3.  **Request**: It sends an HTTP POST request to the `EInkServer` with battery data:
    `POST http://server/index.php?v=4.12&p=98`
4.  **Generation**: The server processes the request and returns:
    -   A **648x480 PNG** optimized for the 4-color display.
    -   Custom Headers: `X-Sleep-Seconds` and `X-Update-Mode` to control the client's next cycle.
5.  **Render**: The client decodes the PNG using nearest-neighbor color mapping and updates the display.
6.  **Deep Sleep**: The client powers down the display and enters Deep Sleep for the duration specified by the server.

## 🛠 Hardware Requirement

- **Display**: GDEY0583F41 5.83" 4-color E-Paper.
- **Controller**: ESP32-S3 (with voltage divider on GPIO 9 for battery monitoring).

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
