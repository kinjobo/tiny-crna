// Vreme v Črni (Open-Meteo): kartica v panelu in stanje za prizor (oblačnost, megla).
const CODES = {
  0: ['Jasno', '☀'], 1: ['Pretežno jasno', '🌤'], 2: ['Delno oblačno', '⛅'], 3: ['Oblačno', '☁'],
  45: ['Megla', '≋'], 48: ['Megla z ivjem', '≋'], 51: ['Rahlo rosenje', '🌦'], 53: ['Rosenje', '🌦'], 55: ['Močno rosenje', '🌦'],
  56: ['Rosenje, ki zmrzuje', '🧊'], 57: ['Rosenje, ki zmrzuje', '🧊'], 61: ['Rahel dež', '☂'], 63: ['Dežuje', '☂'], 65: ['Močan dež', '☂'],
  66: ['Žled', '🧊'], 67: ['Močan žled', '🧊'], 71: ['Rahlo sneži', '❄'], 73: ['Sneži', '❄'], 75: ['Močno sneži', '❄'], 77: ['Snežna zrna', '❄'],
  80: ['Rahle plohe', '🌦'], 81: ['Plohe', '🌧'], 82: ['Močne plohe', '🌧'], 85: ['Snežne plohe', '🌨'], 86: ['Močne snežne plohe', '🌨'],
  95: ['Nevihta', '⚡'], 96: ['Nevihta s točo', '⚡'], 99: ['Močna nevihta s točo', '⚡']
};

export function initWeather(onState) {
  let hasData = false;
  const refresh = async () => {
  try {
    const params = new URLSearchParams({ latitude: '46.4706', longitude: '14.8505', current: 'temperature_2m,weather_code,cloud_cover,wind_speed_10m,snow_depth', timezone: 'Europe/Ljubljana' });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!response.ok) throw new Error(String(response.status));
    const { current } = await response.json();
    const [text, icon] = CODES[current.weather_code] || ['Vremenski podatki', '◌'];
    document.getElementById('weather-temp').textContent = `${Math.round(current.temperature_2m)}°`;
    document.getElementById('weather-text').textContent = `${text} · veter ${Math.round(current.wind_speed_10m)} km/h`;
    document.getElementById('weather-icon').textContent = icon;
    const code = current.weather_code;
    hasData = true;
    setTimeout(refresh, 15 * 60 * 1000); // osvežimo vsakih 15 minut
    onState({ cloud: (current.cloud_cover ?? 30) / 100, fog: code === 45 || code === 48 ? 0.8 : code >= 61 ? 0.35 : 0, code, temp: current.temperature_2m, wind: current.wind_speed_10m, snowDepth: current.snow_depth ?? 0 });
  } catch {
    // ob napaki obdržimo zadnje stanje in poskusimo znova čez 2 minuti
    if (!hasData) document.getElementById('weather-text').textContent = 'Vremena ni mogoče naložiti';
    setTimeout(refresh, 2 * 60 * 1000);
  }
  };
  refresh();
}
