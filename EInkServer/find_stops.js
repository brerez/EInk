require('dotenv').config();
const axios = require('axios');

async function testQuery() {
  const apiKey = process.env.GOLEMIO_API_KEY;
  try {
    const res = await axios.get(`https://api.golemio.cz/v2/pid/departureboards?stopIds=U231Z1P&limit=5`, {
      headers: { 'x-access-token': apiKey }
    });
    const deps = res.data.departures || res.data || [];
    const d = Array.isArray(deps) ? deps : (deps.stops || deps);
    d.forEach(dep => {
       console.log(`Line: ${dep.route?.short_name}, Dest: ${dep.trip?.headsign}, Mins: ${dep.departure_timestamp?.minutes}`);
    });
  } catch (e) {
    console.error(e.response ? e.response.data : e.message);
  }
}
testQuery();
