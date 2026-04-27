# Zivyobraz SV Server

A local web app server built with Node.js and Express to serve HTTP client requests, specifically designed for E-Ink displays. It generates PNG images with weather forecasts, tram departures, and battery status.

## Installation

1. Ensure Node.js is installed.
2. Run `npm install` to install dependencies.
   - *Note: The `canvas` library may require system-level dependencies like `libcairo2-dev`, `libpango1.0-dev`, `libjpeg-dev`, `libgif-dev`, and `librsvg2-dev`.*

## Running the Server

Run `npm start` to start the server on port 3000 (or set the `PORT` environment variable).

The server will be available at `http://localhost:3000`

## API Endpoints

### `GET /`
Returns a simple JSON message confirming the server is running.

### `GET` or `POST /index.php`
The primary endpoint for E-Ink clients. It supports both GET and POST methods for compatibility with various client implementations (like ESP32/ESP8266).

- **Query Parameters / Body Fields:**
  - `timestampCheck` (0 or 1): If 1, the server only returns headers (for sync/sleep calculation) and an empty body.
  - `width` / `height`: Desired image dimensions (defaults to 648x480).
  - `v` / `voltage`: Battery voltage to display.
  - `p` / `percentage`: Battery percentage to display.

- **Headers:**
  - `X-API-Key`: Optional for local testing.
  - `X-Sleep-Seconds`: Suggested sleep time for the client until the next update.
  - `X-Update-Mode`: `0` for Quick (partial refresh), `1` for Full refresh.
  - `Timestamp`: Current server Unix timestamp.

- **Response:**
  - If `timestampCheck=1`: Headers only, 200 OK.
  - Otherwise: `image/png` buffer containing the generated display content.