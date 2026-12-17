type Weather = { at: number; temp: number; code: number };

const WEATHER_TTL = 15 * 60 * 1000;
const WEATHER_KEY = 'weather:v1';
const CODES: [number, string][] = [
  [0, 'clear'],
  [2, 'partly cloudy'],
  [3, 'overcast'],
  [48, 'foggy'],
  [57, 'drizzle'],
  [67, 'rain'],
  [77, 'snow'],
  [82, 'showers'],
  [86, 'snow showers'],
  [99, 'thunderstorm'],
];

const describe = (code: number) => CODES.find(([max]) => code <= max)?.[1] ?? '';

function offsetMinutes(timeZone: string, date = new Date()) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = name?.match(/GMT([+-])(\d{2}):(\d{2})/);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

function relative(timeZone: string) {
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!mine || mine === timeZone) return '';
  const diff = offsetMinutes(timeZone) - offsetMinutes(mine);
  if (!diff) return '';
  const abs = Math.abs(diff);
  const span = `${Math.floor(abs / 60)}h${abs % 60 ? String(abs % 60).padStart(2, '0') : ''}`;
  return `You're ${span} ${diff > 0 ? 'behind' : 'ahead'}`;
}

async function weather(lat: number, lng: number): Promise<Weather | null> {
  try {
    const cached: Weather = JSON.parse(localStorage.getItem(WEATHER_KEY) ?? 'null');
    if (cached && Date.now() - cached.at < WEATHER_TTL) return cached;
  } catch {}
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const { current } = await res.json();
    const data = { at: Date.now(), temp: Math.round(current.temperature_2m), code: current.weather_code };
    try {
      localStorage.setItem(WEATHER_KEY, JSON.stringify(data));
    } catch {}
    return data;
  } catch {
    return null;
  }
}

/** Builds the pin and its live label (Paris time, weather, offset) from the map element's data. */
export function createPin(el: HTMLElement) {
  const tz = el.dataset.tz!;
  const wrap = document.createElement('div');
  wrap.className = 'pin-wrap';
  wrap.innerHTML = `<span class="pin"></span><span class="pin-label"><span data-name></span><span data-extra></span></span>`;
  wrap.querySelector('[data-name]')!.textContent = el.dataset.name!;
  const extra = wrap.querySelector<HTMLElement>('[data-extra]')!;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  let sky = '';
  const render = () => {
    extra.textContent = ['', clock.format(new Date()), sky, relative(tz)].filter((p, i) => !i || p).join(' · ');
  };
  render();
  weather(Number(el.dataset.lat), Number(el.dataset.lng)).then((w) => {
    if (!w) return;
    sky = `${w.temp}°C, ${describe(w.code)}`;
    render();
  });
  const untilNextMinute = () => 60000 - (Date.now() % 60000);
  let timer = window.setTimeout(function tick() {
    render();
    timer = window.setTimeout(tick, untilNextMinute());
  }, untilNextMinute());
  return { wrap, stop: () => clearTimeout(timer) };
}
