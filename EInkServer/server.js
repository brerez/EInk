const express = require('express');
const axios = require('axios');
const { createCanvas } = require('canvas');
require('dotenv').config();
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Middleware to log all queries
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path} - Query:`, req.query);
  next();
});

// Function to fetch weather data from Open-Meteo
async function fetchWeather(latitude = 50.0833, longitude = 14.4167) {
  try {
    const response = await axios.get('https://api.open-meteo.com/v1/forecast', {
      params: {
        latitude,
        longitude,
        current: 'temperature_2m,weather_code,relative_humidity_2m',
        hourly: 'temperature_2m,weather_code',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min',
        timezone: 'Europe/Prague'
      }
    });
    return response.data;
  } catch (error) {
    console.error('Weather API error:', error.message);
    return null;
  }
}

// Function to fetch tram departures from Golemio API
async function fetchTramDepartures(stopId) {
  try {
    const res = await axios.get(`https://api.golemio.cz/v2/pid/departureboards?ids=${stopId}&limit=5`, {
      headers: { 'x-access-token': process.env.GOLEMIO_API_KEY }
    });
    const deps = res.data.departures || res.data || [];
    const d = Array.isArray(deps) ? deps : (deps.stops || deps);
    return d.map(dep => {
      let timeText = '--:--';
      const ts = dep.departure_timestamp?.predicted || dep.departure_timestamp?.scheduled;
      if (ts) {
        const date = new Date(ts);
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Europe/Prague', hour: 'numeric', minute: 'numeric', hour12: false
        }).formatToParts(date);
        let hh = '00', mm = '00';
        parts.forEach(({ type, value }) => {
            if (type === 'hour') hh = value.padStart(2, '0');
            if (type === 'minute') mm = value.padStart(2, '0');
        });
        timeText = `${hh === '24' ? '00' : hh}:${mm}`;
      }
      return {
        line: dep.route?.short_name || '?',
        time: timeText
      };
    });
  } catch (error) {
    console.error('Tram API error:', error.message);
    return [];
  }
}

// Function to generate PNG image
async function generateDisplayImage(width, height, data, weather) {
  try {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Top banner
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, 55);

    const now = new Date();
    const dateText = now.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      timeZone: 'Europe/Prague'
    });
    const timeText = `Last update: ${now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Europe/Prague'
    })}`;

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px Arial';
    ctx.textAlign = 'left';
    ctx.fillText(timeText, 20, 36);
    ctx.textAlign = 'right';
    ctx.fillText(dateText, width - 20, 36);

    // Battery Info (Middle)
    const batteryX = width / 2;
    const batteryY = 22;
    const p = data.p !== undefined ? parseInt(data.p) : (data.percentage !== undefined ? parseInt(data.percentage) : null);
    const v = data.v !== undefined ? data.v : (data.voltage !== undefined ? data.voltage : 'N/A');
    
    drawBatteryIcon(ctx, batteryX, batteryY, p);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(`${v}${v === 'N/A' ? '' : 'V'}`, batteryX, 48);

    // Weather Row (Y range ~70 to 230)
    const row1Y = 70;
    const row1Height = 160;

    // Main weather panel (Left Side)
    ctx.fillStyle = '#FFFF00';
    ctx.fillRect(15, row1Y, 320, row1Height);
    
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    
    if (weather && weather.current) {
      // Temperature (Big)
      ctx.font = 'bold 92px Arial';
      ctx.fillText(`${Math.round(weather.current.temperature_2m)}°`, 30, row1Y + 90);
      
      // Condition Text
      const condition = weatherCodeToText(weather.current.weather_code);
      ctx.font = 'bold 28px Arial';
      ctx.fillText(condition, 30, row1Y + 125);
      
      // Daily Range (Smaller)
      const low = weather.daily.temperature_2m_min[0];
      const high = weather.daily.temperature_2m_max[0];
      ctx.font = '20px Arial';
      ctx.fillText(`L:${Math.round(low)}° H:${Math.round(high)}°`, 30, row1Y + 152);
      
    // Weather Icon (Next to temp, inside rect)
      drawWeatherIcon(ctx, 255, row1Y + 75, weather.current.weather_code);
    } else {
      ctx.font = 'bold 84px Arial';
      ctx.fillText(`N/A`, 30, row1Y + 90);
      ctx.font = 'bold 26px Arial';
      ctx.fillText('Weather Unavailable', 30, row1Y + 125);
    }

    // Graph panel (Right Side)
    if (weather && weather.hourly && weather.hourly.temperature_2m) {
      drawTemperatureGraph(ctx, weather.hourly.temperature_2m, 340, row1Y, 293, row1Height);
    } else {
      ctx.strokeStyle = '#000000'; // Black
      ctx.lineWidth = 1;
      ctx.strokeRect(340, row1Y, 293, row1Height);
      ctx.fillStyle = '#000000'; // Black
      ctx.font = '16px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('Graph Unavailable', 340 + 293/2, row1Y + row1Height/2);
    }

    // Row 2 (Trams or Night Scene)
    const { hour } = getPragueTime();
    const isNight = hour >= 21 || hour < 6;

    if (isNight) {
      drawNightScene(ctx, 15, 245, width - 30, 225);
    } else {
      await drawTramsSection(ctx, 15, 245, width - 30, 225);
    }

    return canvas.toBuffer('image/png', {
      compressionLevel: 6,
      filters: canvas.PNG_FILTER_NONE
    });
  } catch (error) {
    console.error('Image generation error:', error);
    throw error;
  }
}

function drawWeatherIcon(ctx, x, y, code) {
  ctx.save();
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 4;
  ctx.fillStyle = '#ffffff';

  if ([0].includes(code)) { // Clear/Sun
    // Sun core
    ctx.beginPath();
    ctx.arc(x, y, 32, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    // Inner yellow circle for better recognition
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, 2 * Math.PI);
    ctx.fillStyle = '#FFFF00';
    ctx.fill();
    ctx.stroke();
    // Distinct rays
    for (let i = 0; i < 8; i++) {
      const angle = (Math.PI / 4) * i;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(angle) * 42, y + Math.sin(angle) * 42);
      ctx.lineTo(x + Math.cos(angle) * 58, y + Math.sin(angle) * 58);
      ctx.stroke();
    }
  } else if ([1, 2, 3].includes(code)) { // Cloudy
    ctx.beginPath();
    ctx.arc(x - 20, y + 10, 20, 0, 2 * Math.PI);
    ctx.arc(x, y - 10, 28, 0, 2 * Math.PI);
    ctx.arc(x + 25, y + 5, 22, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  } else if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) { // Rain
    ctx.beginPath();
    ctx.arc(x - 15, y - 10, 20, 0, 2 * Math.PI);
    ctx.arc(x + 10, y - 15, 25, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x - 15 + i * 15, y + 15);
      ctx.lineTo(x - 20 + i * 15, y + 35);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.arc(x, y, 30, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.restore();
}

async function drawTramsSection(ctx, x, y, width, height) {
  ctx.save();
  ctx.fillStyle = '#ffffff'; // White
  roundRect(ctx, x, y, width, height, 10, true, false);
  ctx.strokeStyle = '#000000'; // Black
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, width, height);

  const colWidth = width / 3;

  // Fetch real data
  const depsKam8 = await fetchTramDepartures('U231Z1P');
  const depsKamHrad = await fetchTramDepartures('U231Z2P');
  const depsVele = await fetchTramDepartures('U841Z1P');

  // Station 1: Kamenická (Prague 8)
  drawStation(ctx, x, y + 15, colWidth, 'KAMENICKÁ', '➔ PRAGUE 8', depsKam8);

  // Station 2: Kamenická (Hradčanská)
  drawStation(ctx, x + colWidth, y + 15, colWidth, 'KAMENICKÁ', '➔ HRADČANSKÁ', depsKamHrad);

  // Station 3: Veletržní palác
  drawStation(ctx, x + colWidth * 2, y + 15, colWidth, 'VELETRŽNÍ P.', '➔ CITY CENTER', depsVele);

  // Draw dividers
  ctx.beginPath();
  ctx.moveTo(x + colWidth, y);
  ctx.lineTo(x + colWidth, y + height);
  ctx.moveTo(x + colWidth * 2, y);
  ctx.lineTo(x + colWidth * 2, y + height);
  ctx.stroke();

  ctx.restore();
}

function drawNightScene(ctx, x, y, width, height) {
  ctx.save();
  // Background (Black)
  ctx.fillStyle = '#000000';
  roundRect(ctx, x, y, width, height, 10, true, false);
  
  // Moon (Crescent)
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x + width - 80, y + 60, 35, 0, 2 * Math.PI);
  ctx.fill();
  
  // "Cut out" the crescent
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(x + width - 100, y + 50, 35, 0, 2 * Math.PI);
  ctx.fill();
  
  // Fixed Stars
  ctx.fillStyle = '#ffffff';
  const stars = [
    [0.1, 0.2], [0.15, 0.5], [0.2, 0.8], [0.3, 0.3], [0.4, 0.1],
    [0.5, 0.6], [0.6, 0.2], [0.7, 0.4], [0.8, 0.1], [0.9, 0.7],
    [0.25, 0.4], [0.35, 0.7], [0.55, 0.3], [0.75, 0.8], [0.85, 0.3]
  ];
  stars.forEach(([sx, sy]) => {
    ctx.beginPath();
    ctx.arc(x + sx * width, y + sy * height, 1.5, 0, 2 * Math.PI);
    ctx.fill();
  });
  
  // Text
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('Good Night', x + width / 2, y + height / 2 + 15);
  
  ctx.restore();
}

function drawStation(ctx, x, y, width, stationName, direction, departures) {
  // Tram icon next to station name
  ctx.fillStyle = '#FF0000'; // Red
  roundRect(ctx, x + 10, y + 5, 25, 18, 3, true, false);
  ctx.fillStyle = '#ffffff'; // White
  ctx.fillRect(x + 12, y + 7, 21, 6);
  
  // Station Name (Line 1)
  ctx.fillStyle = '#000000'; // Black
  ctx.font = 'bold 12px Arial';
  ctx.textAlign = 'left';
  ctx.fillText(stationName, x + 40, y + 12);
  
  // Direction (Line 2)
  ctx.font = 'bold 15px Arial';
  ctx.fillText(direction, x + 40, y + 28);
  
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#000000'; // Black
  ctx.beginPath();
  ctx.moveTo(x + 10, y + 36);
  ctx.lineTo(x + width - 10, y + 36);
  ctx.stroke();

  departures.forEach((dep, i) => {
    const rowY = y + 45 + i * 32;
    
    // Line number box - ALWAYS BLACK
    ctx.fillStyle = '#000000';
    roundRect(ctx, x + 10, rowY, 35, 26, 5, true, false);
    ctx.fillStyle = '#ffffff'; // White text
    ctx.font = 'bold 16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(dep.line, x + 27, rowY + 19);
    
    // Time
    ctx.fillStyle = '#000000'; // Black
    ctx.font = 'bold 18px Arial';
    ctx.textAlign = 'right';
    ctx.fillText(dep.time, x + width - 10, rowY + 20);
  });
}

function roundRect(ctx, x, y, width, height, radius, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  if (fill) ctx.fill();
  if (stroke) ctx.stroke();
}


function weatherCodeToText(code) {
  if ([0].includes(code)) return 'Clear';
  if ([1, 2, 3].includes(code)) return 'Cloudy';
  if ([45, 48].includes(code)) return 'Fog';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Rain';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Snow';
  return 'Weather';
}

function weatherCodeToShortText(code) {
  if ([0].includes(code)) return 'SUN';
  if ([1, 2, 3].includes(code)) return 'CLDY';
  if ([45, 48].includes(code)) return 'FOG';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'RAIN';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'SNOW';
  return 'N/A';
}

// Helper to get current time in Prague
function getPragueTime() {
  const now = new Date();
  const options = {
    timeZone: 'Europe/Prague',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false
  };
  const formatter = new Intl.DateTimeFormat('en-US', options);
  const parts = formatter.formatToParts(now);
  const time = {};
  parts.forEach(({ type, value }) => {
    if (type !== 'literal') time[type] = parseInt(value);
  });
  return time;
}

// Helper to calculate ESP sleep and update mode
function calculateSchedule() {
  const { hour, minute, second } = getPragueTime();
  let sleepSeconds = 0;
  let updateMode = 0; // 0 = quick, 1 = full

  const isDaytime = hour >= 6 && hour < 21;

  if (isDaytime) {
    // Daytime: Every 20 mins (00, 20, 40)
    const nextMinute = Math.ceil((minute + 0.1) / 20) * 20;
    const minutesToWait = nextMinute - minute;
    sleepSeconds = minutesToWait * 60 - second;
    updateMode = 0; // Quick
  } else {
    // Nighttime: Every hour (00)
    const minutesToWait = 60 - minute;
    sleepSeconds = minutesToWait * 60 - second;
    
    // Exception: 5 AM update sleeps until 6 AM (Daytime), so use Quick
    if (hour === 5) {
      updateMode = 0; // Quick
    } else {
      updateMode = 1; // Full
    }
  }

  // Minimum sleep of 30 seconds to prevent loops if time is identical
  if (sleepSeconds < 30) {
    sleepSeconds += (isDaytime ? 20 : 60) * 60;
  }

  return { sleepSeconds, updateMode, hour, minute };
}

// Helper to draw battery icon
function drawBatteryIcon(ctx, x, y, percentage) {
  ctx.save();
  const bWidth = 34;
  const bHeight = 16;
  const tipSize = 4;
  
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  
  // Body
  ctx.strokeRect(x - bWidth / 2, y - bHeight / 2, bWidth, bHeight);
  
  // Tip
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + bWidth / 2, y - tipSize / 2, 3, tipSize);
  
  if (percentage === null || isNaN(percentage)) {
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('?', x, y + 5);
  } else {
    const fillPercent = Math.min(100, Math.max(0, percentage));
    const fillWidth = (bWidth - 6) * (fillPercent / 100);
    
    if (fillPercent < 20) ctx.fillStyle = '#FF0000'; // Red if low
    else ctx.fillStyle = '#FFFF00'; // Yellow fill
    
    ctx.fillRect(x - bWidth / 2 + 3, y - bHeight / 2 + 3, fillWidth, bHeight - 6);
  }
  ctx.restore();
}

// Function to draw temperature graph
function drawTemperatureGraph(ctx, temps, x, y, width, height) {
  if (temps.length < 2) return;

  // Use fixed 00:00 to 24:00 for current day
  const today24Hours = temps.slice(0, 24);
  const minTemp = Math.min(0, ...today24Hours);
  const maxTemp = Math.max(30, ...today24Hours);
  const tempRange = maxTemp - minTemp || 1;

  ctx.fillStyle = '#ffffff'; // White
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = '#000000'; // Black
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, width, height);

  // Plot area padding - Adjusted to avoid label clipping
  const px = x + 38;
  const py = y + 15;
  const pWidth = width - 58;
  const pHeight = height - 42;

  ctx.strokeStyle = '#000000'; // Black (was light grey)
  ctx.lineWidth = 0.5; // Very thin
  for (let i = 0; i <= 4; i++) {
    const yGrid = py + (i * pHeight / 4);
    ctx.beginPath();
    ctx.moveTo(px, yGrid);
    ctx.lineTo(px + pWidth, yGrid);
    ctx.stroke();
  }

  ctx.strokeStyle = '#000000'; // Black
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py + pHeight);
  ctx.lineTo(px + pWidth, py + pHeight);
  ctx.stroke();

  ctx.strokeStyle = '#000000'; // Black (was orange)
  ctx.lineWidth = 4;
  ctx.beginPath();
  today24Hours.forEach((temp, index) => {
    const xPos = px + (index / 23) * pWidth;
    const yPos = py + pHeight - ((temp - minTemp) / tempRange) * pHeight;
    if (index === 0) ctx.moveTo(xPos, yPos);
    else ctx.lineTo(xPos, yPos);
  });
  ctx.stroke();

  ctx.fillStyle = '#FF0000'; // Red (was light red)
  today24Hours.forEach((temp, index) => {
    if (index % 4 !== 0) return;
    const xPos = px + (index / 23) * pWidth;
    const yPos = py + pHeight - ((temp - minTemp) / tempRange) * pHeight;
    ctx.beginPath();
    ctx.arc(xPos, yPos, 5, 0, 2 * Math.PI);
    ctx.fill();
  });

  ctx.fillStyle = '#000000'; // Black
  ctx.font = 'bold 12px Arial';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const temp = maxTemp - (i * tempRange / 4);
    const yPos = py + (i * pHeight / 4) + 4;
    ctx.fillText(`${temp.toFixed(0)}°`, px - 8, yPos);
  }

  ctx.textAlign = 'center';
  ctx.font = '12px Arial';
  for (let i = 0; i <= 4; i++) {
    const hour = i * 6;
    const xPos = px + (i / 4) * pWidth;
    // Special handling for 24:00 to keep it inside
    if (i === 4) {
      ctx.textAlign = 'right';
      ctx.fillText(`24:00`, xPos, py + pHeight + 20);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(`${hour}:00`, xPos, py + pHeight + 20);
    }
  }
}

// Basic route
app.get('/', (req, res) => {
  res.json({ message: 'Server is running' });
});

// Shared handler for index.php (handles both GET and POST)
const handleIndexPhp = async (req, res) => {
  const timestampCheck = req.query.timestampCheck === '1';
  const apiKey = req.headers['x-api-key'];

  // Combine body and query data to support both POST and GET parameters
  const data = { ...req.body, ...req.query };

  console.log(`Client ${req.method} request data:`, data);
  
  // Calculate lifecycle (sleep and update mode)
  const { sleepSeconds, updateMode, hour, minute } = calculateSchedule();
  console.log(`Schedule: Time in Prague ${hour}:${minute}, Sleep: ${sleepSeconds}s, Mode: ${updateMode === 0 ? 'Quick' : 'Full'}`);

  // Set response headers
  res.set('Timestamp', Math.floor(Date.now() / 1000)); // Unix timestamp
  res.set('X-Sleep-Seconds', sleepSeconds.toString());
  res.set('X-Update-Mode', updateMode.toString());
  res.set('PreciseSleep', sleepSeconds.toString()); // Backward compatibility
  res.set('Rotate', '0'); // Rotation angle
  res.set('ShowNoWifiError', '0');

  if (timestampCheck) {
    // For timestamp check, just headers, empty body
    res.status(200).send('');
  } else {
    try {
      // Fetch weather data for Prague (Bubenec)
      const weather = await fetchWeather(50.0883, 14.4167);
      
      // Get display dimensions from data (merged body and query)
      const width = parseInt(data.display?.width || data.width || 648);
      const height = parseInt(data.display?.height || data.height || 480);
      
      // Generate PNG image - now passes weather even if null
      const pngBuffer = await generateDisplayImage(width, height, data, weather);
      
      // Send PNG response
      res.set('Content-Type', 'image/png');
      res.status(200).send(pngBuffer);
    } catch (error) {
      console.error('Error generating image:', error);
      res.status(500).send('Error generating display image');
    }
  }
};

// Route for the HTTP client - support both GET and POST
app.get('/index.php', handleIndexPhp);
app.post('/index.php', handleIndexPhp);


app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});