import { createPin, haversineKm } from './live';
import { addVisitorZone, locateVisitor, ZONE_KM, type Visitor } from './visitor';

const STYLE = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';
// Retina is plenty for a map this size; 3x phones would render 2.25x the pixels for no visible gain.
const MAX_PIXEL_RATIO = 2;
const MIN_ZOOM = 3;
const MAX_ZOOM = 14;
const WHEEL_RATE = 1 / 300;
// Wheel zoom only after the pointer rests this long without the page moving: passing over never traps the scroll.
const HOVER_INTENT = 400;
// After a trackpad pinch, wheel zoom stays on this long so the gesture finishes in one piece.
const PINCH_HOLD = 300;
const SAME_TOWN_KM = 10;
const FIT_MAX_KM = 900;
const FIT_PADDING = 48;
const KM_PER_DEG = 111.32;
const TILE = 512;
// Smallest box left for the fit once paddings are taken: on a narrow map the extra room is dropped, never the fit.
const MIN_FIT_BOX = 96;
const FLIP_MARGIN = 12;
const FIT_MAX_ZOOM = 9;
const FIT_DURATION = 1200;
const FIT_VISIBLE = 0.6;
// The fit waits for the page to be still, so its frames never compete with the reader's scroll.
const FIT_IDLE = 200;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');

export async function mountMap(el: HTMLElement, note?: HTMLElement | null) {
  const aborter = new AbortController();
  // Start the IP lookup alongside the map code, not after it.
  const visitorPromise = locateVisitor(aborter.signal);

  const [{ Map, Marker, NavigationControl, setWorkerUrl }, { default: workerUrl }] = await Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ]);
  setWorkerUrl(workerUrl);
  const center: [number, number] = [Number(el.dataset.lng), Number(el.dataset.lat)];
  const touch = coarse.matches;
  const map = new Map({
    container: el,
    style: STYLE,
    center,
    zoom: Number(el.dataset.zoom),
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    scrollZoom: false,
    dragRotate: false,
    pitchWithRotate: false,
    // Touch: one finger scrolls the page, two fingers move and zoom the map.
    cooperativeGestures: touch,
    attributionControl: { compact: true },
    pixelRatio: Math.min(devicePixelRatio, MAX_PIXEL_RATIO),
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.scrollZoom.setWheelZoomRate(WHEEL_RATE);
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

  const pin = parseFloat(getComputedStyle(el).getPropertyValue('--pin'));
  const { wrap, stop, setDistance } = createPin(el, note);
  new Marker({ element: wrap, anchor: 'left', offset: [-pin / 2, 0] }).setLngLat(center).addTo(map);

  // The label reads right of the pin; when that would run off the map, it moves to the left.
  // Checked only when a move ends, never during one.
  const labelEl = wrap.querySelector<HTMLElement>('.pin-label');
  const flipLabel = () => {
    if (!labelEl) return;
    const x = map.project(center).x;
    const w = labelEl.offsetWidth;
    wrap.toggleAttribute('data-flip', x + w + FLIP_MARGIN > el.clientWidth && x - w - FLIP_MARGIN > 0);
  };
  map.on('moveend', flipLabel);
  map.on('resize', flipLabel);

  // ---- Wheel zoom by hover intent (desktop) ----
  let armed = false;
  let intent = 0;
  let pinchTimer = 0;
  const cancelIntent = () => {
    clearTimeout(intent);
    intent = 0;
    removeEventListener('scroll', cancelIntent);
  };
  const arm = () => {
    if (armed || intent) return;
    // Listen to the page scroll only while waiting: nothing runs between hovers.
    addEventListener('scroll', cancelIntent, { passive: true });
    intent = window.setTimeout(() => {
      cancelIntent();
      armed = true;
      map.scrollZoom.enable();
    }, HOVER_INTENT);
  };
  const disarm = () => {
    cancelIntent();
    clearTimeout(pinchTimer);
    armed = false;
    map.scrollZoom.disable();
  };
  // Trackpad pinch arrives as wheel + ctrlKey: always zoom the map, never the page.
  // Capture phase, so the handler is on before MapLibre sees this same event.
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey || armed) return;
    map.scrollZoom.enable();
    clearTimeout(pinchTimer);
    pinchTimer = window.setTimeout(() => !armed && map.scrollZoom.disable(), PINCH_HOLD);
  };
  if (!touch) {
    el.addEventListener('pointerenter', arm);
    el.addEventListener('pointermove', arm, { passive: true });
    el.addEventListener('pointerleave', disarm);
    el.addEventListener('wheel', onWheel, { capture: true, passive: true });
  }

  // ---- Visitor: distance line, zone, and a one-time fit when close enough ----
  let fitObserver: IntersectionObserver | null = null;
  let idleTimer = 0;
  let stopWaiting = () => {};
  type Bounds = [[number, number], [number, number]];
  // Where a point would land, in container pixels, for a camera that has not moved yet (Web Mercator).
  const projectFor = (cam: { center: { lng: number; lat: number }; zoom: number }, lng: number, lat: number) => {
    const wx = (x: number) => (x + 180) / 360;
    const wy = (y: number) => {
      const s = Math.sin((y * Math.PI) / 180);
      return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    };
    const scale = TILE * 2 ** cam.zoom;
    return {
      x: (wx(lng) - wx(cam.center.lng)) * scale + el.clientWidth / 2,
      y: (wy(lat) - wy(cam.center.lat)) * scale + el.clientHeight / 2,
    };
  };
  const fitWhenStill = (bounds: Bounds, v: Visitor) => {
    stopWaiting = () => {
      clearTimeout(idleTimer);
      removeEventListener('scroll', wait);
    };
    const go = () => {
      stopWaiting();
      // The pin label runs right of the pin: keep room for it only when the pin sits on the east edge.
      // The map is rendered taller than it shows (map-stage.ts): frame inside the visible band only.
      const band = parseFloat(el.dataset.band ?? '') || 0;
      const w = el.clientWidth;
      const h = el.clientHeight - 2 * band;
      const pad = Math.min(FIT_PADDING, (Math.min(w, h) - MIN_FIT_BOX) / 2);
      let label = center[0] > v.lng ? (wrap.querySelector<HTMLElement>('.pin-label')?.offsetWidth ?? 0) : 0;
      if (w - 2 * pad - label < MIN_FIT_BOX) label = 0;
      const padding = { top: pad + band, bottom: pad + band, left: pad, right: pad + label };
      // The message window sits bottom-left: if the pin or the zone would land under it, lift the view above it.
      if (note?.offsetHeight) {
        const cam = map.cameraForBounds(bounds, { padding, maxZoom: FIT_MAX_ZOOM });
        const inset = parseFloat(getComputedStyle(note).left) || 0;
        const right = inset + note.offsetWidth;
        const top = el.clientHeight - band - inset - note.offsetHeight;
        const covered = (lng: number, lat: number) => {
          const p = projectFor(cam as { center: { lng: number; lat: number }; zoom: number }, lng, lat);
          return p.x < right && p.y > top;
        };
        const lifted = pad + note.offsetHeight + inset;
        if (cam && h - pad - lifted >= MIN_FIT_BOX && (covered(center[0], center[1]) || covered(v.lng, v.lat))) {
          padding.bottom = lifted + band;
        }
      }
      map.fitBounds(bounds, {
        padding,
        maxZoom: FIT_MAX_ZOOM,
        duration: reduce.matches ? 0 : FIT_DURATION,
      });
    };
    const wait = () => {
      clearTimeout(idleTimer);
      idleTimer = window.setTimeout(go, FIT_IDLE);
    };
    addEventListener('scroll', wait, { passive: true });
    wait();
  };
  const placeVisitor = (v: Visitor) => {
    const km = haversineKm(center[1], center[0], v.lat, v.lng);
    setDistance(km);
    if (km < SAME_TOWN_KM) return;
    addVisitorZone(map, v);
    if (km > FIT_MAX_KM) return;
    // The whole zone fits, not just its centre.
    const dLat = ZONE_KM / KM_PER_DEG;
    const dLng = ZONE_KM / (KM_PER_DEG * Math.cos((v.lat * Math.PI) / 180));
    const bounds: [[number, number], [number, number]] = [
      [Math.min(center[0], v.lng - dLng), Math.min(center[1], v.lat - dLat)],
      [Math.max(center[0], v.lng + dLng), Math.max(center[1], v.lat + dLat)],
    ];
    fitObserver = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        fitObserver?.disconnect();
        fitObserver = null;
        fitWhenStill(bounds, v);
      },
      { threshold: FIT_VISIBLE },
    );
    fitObserver.observe(el);
  };
  const loaded = new Promise<void>((resolve) => (map.loaded() ? resolve() : map.once('load', () => resolve())));
  Promise.all([visitorPromise, loaded]).then(([v]) => {
    if (v && !aborter.signal.aborted) placeVisitor(v);
  });

  return () => {
    aborter.abort();
    disarm();
    fitObserver?.disconnect();
    stopWaiting();
    el.removeEventListener('pointerenter', arm);
    el.removeEventListener('pointermove', arm);
    el.removeEventListener('pointerleave', disarm);
    el.removeEventListener('wheel', onWheel, { capture: true });
    stop();
    map.remove();
  };
}
