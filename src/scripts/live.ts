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

// ---- Note: a message for the local time here, and how far the visitor is ----

const EARTH_KM = 6371;
const ROAD_FACTOR = 1.25;
const ROAD_KMH = 85;
const SAME_TOWN_KM = 10;
const DRIVE_KM = 900;
const FLIGHT_KM = 2500;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Line 1: what the local time here means for a reply. */
export function messageFor(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  const day = parts.find((p) => p.type === 'weekday')?.value;
  const hour = Number(parts.find((p) => p.type === 'hour')?.value);
  if (day === 'Sat' || day === 'Sun') return "It's the weekend here. I'll reply on Monday, maybe sooner.";
  if (hour >= 7 && hour < 12) return "Morning in Périgueux. I'm at my desk.";
  if (hour >= 12 && hour < 14) return "Lunch break here. I'll reply this afternoon.";
  if (hour >= 14 && hour < 19) return 'Afternoon here. Good time to write.';
  if (hour >= 19 && hour < 23) return "Evening here. I'll reply tomorrow morning.";
  return 'Périgueux is asleep. Your message will be the first thing I read.';
}

const halfHours = (h: number) => {
  const v = Math.max(0.5, Math.round(h * 2) / 2);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

/** Line 2: how far the visitor is, from a straight-line distance in km. */
export function distanceLine(km: number) {
  if (km < SAME_TOWN_KM) return "You're in Périgueux too. Coffee's on me.";
  const hours = (km * ROAD_FACTOR) / ROAD_KMH;
  if (hours <= 1) return `We're about ${Math.max(5, Math.round((hours * 60) / 5) * 5)} min apart. Easy to meet.`;
  if (hours <= 5) return `We're only about ${halfHours(hours)} h apart by road.`;
  if (km <= DRIVE_KM) return `About ${halfHours(hours)} h by road, or one call away.`;
  if (km <= FLIGHT_KM) return 'A short flight away, or a quick call.';
  return `${(Math.round(km / 100) * 100).toLocaleString('en-US')} km apart. Video calls work fine.`;
}

/** Builds the pin and its live label (Paris time, weather, offset) from the map element's data. */
export function createPin(el: HTMLElement, note?: HTMLElement | null) {
  const tz = el.dataset.tz!;
  const wrap = document.createElement('div');
  wrap.className = 'pin-wrap';
  wrap.innerHTML = `<span class="pin"></span><span class="pin-label"><span data-name></span><span data-extra></span></span>`;
  wrap.querySelector('[data-name]')!.textContent = el.dataset.name!;
  const extra = wrap.querySelector<HTMLElement>('[data-extra]')!;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  let sky = '';
  const line1 = note?.querySelector<HTMLElement>('[data-note-time]');
  const line2 = note?.querySelector<HTMLElement>('[data-note-distance]');
  // Written only when the text changes, so the polite live region never re-announces the same line.
  const write = (node: HTMLElement | null | undefined, text: string) => {
    if (node && node.textContent !== text) node.textContent = text;
  };
  const render = () => {
    const now = new Date();
    write(extra, ['', clock.format(now), sky, relative(tz)].filter((p, i) => !i || p).join(' · '));
    write(line1, messageFor(now, tz));
  };
  render();
  weather(Number(el.dataset.lat), Number(el.dataset.lng)).then((w) => {
    if (!w) return;
    sky = `${w.temp}°C, ${describe(w.code)}`;
    render();
  });
  const untilNextMinute = () => 60000 - (Date.now() % 60000);
  let timer = window.setTimeout(function tick() {
    if (!document.hidden) render();
    timer = window.setTimeout(tick, untilNextMinute());
  }, untilNextMinute());
  // Catch up straight away when the tab comes back, since hidden ticks skip the render.
  const onVisible = () => !document.hidden && render();
  document.addEventListener('visibilitychange', onVisible);
  return {
    wrap,
    /** Shows line 2 once the visitor's rough distance is known. */
    setDistance: (km: number) => {
      if (!line2) return;
      write(line2, distanceLine(km));
      line2.hidden = false;
    },
    stop: () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
