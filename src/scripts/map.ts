import { createPin } from './live';

const STYLE = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';

export async function mountMap(el: HTMLElement) {
  const [{ Map, Marker, NavigationControl, setWorkerUrl }, { default: workerUrl }] = await Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ]);
  setWorkerUrl(workerUrl);
  const center: [number, number] = [Number(el.dataset.lng), Number(el.dataset.lat)];
  const map = new Map({
    container: el,
    style: STYLE,
    center,
    zoom: Number(el.dataset.zoom),
    scrollZoom: false,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: { compact: true },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  el.addEventListener('click', () => map.scrollZoom.enable());
  el.addEventListener('mouseleave', () => map.scrollZoom.disable());

  const pin = parseFloat(getComputedStyle(el).getPropertyValue('--pin'));
  const { wrap, stop } = createPin(el);
  new Marker({ element: wrap, anchor: 'left', offset: [-pin / 2, 0] }).setLngLat(center).addTo(map);

  return () => {
    stop();
    map.remove();
  };
}
