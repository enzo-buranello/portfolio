// About map stage:
// 1. End of page: the last scroll position puts the map centre at the viewport centre (bottom padding set here).
// 2. Focus: the map grows slightly in height while it sits near the viewport centre (no layout shift).
// 3. Handle: drag to resize the height by hand; it springs back on the next scroll or page change.

const GROW = 0.05;
const GROW_ZONE = 0.3;
const DRAG_MIN = 0.6;
const DRAG_MAX = 1.8;
const KEY_STEP = 16;
const MIN_PAD = 40;
const RELEASE_GUARD = 250;
const RESIZE_DEBOUNCE = 150;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');

function docTop(el: HTMLElement) {
  let y = 0;
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
  return y;
}

export function initMapStage(map: HTMLElement, handle: HTMLElement) {
  const page = document.querySelector<HTMLElement>('.page');
  let base = 0;
  let extra = 0;
  let dragging = false;
  let guardUntil = 0;
  let frame = 0;
  let resizeTimer = 0;

  const apply = () => {
    frame = 0;
    if (!base) return;
    const r = map.getBoundingClientRect();
    const d = Math.abs(r.top + r.height / 2 - innerHeight / 2) / (innerHeight * GROW_ZONE);
    const g = reduce.matches ? 0 : Math.max(0, 1 - d);
    const grow = base * GROW * g * g * (3 - 2 * g);
    map.style.height = `${base + grow + extra}px`;
    // Growth is centred and takes no room, so the page never shifts under the reader.
    map.style.marginBlock = `${-grow / 2}px`;
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };

  const measure = () => {
    map.style.height = '';
    map.style.marginBlock = '';
    extra = 0;
    base = map.offsetHeight;
    if (page) {
      page.style.paddingBottom = '';
      const pad = parseFloat(getComputedStyle(page).paddingBottom);
      const end = docTop(map) + base / 2 + innerHeight / 2;
      const gap = end - document.documentElement.scrollHeight;
      page.style.paddingBottom = `${Math.max(MIN_PAD, pad + gap)}px`;
    }
    apply();
  };

  const onScroll = () => {
    if (extra && !dragging && performance.now() > guardUntil) extra = 0;
    request();
  };
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(measure, RESIZE_DEBOUNCE);
  };

  const setExtra = (v: number) => {
    extra = Math.min(base * (DRAG_MAX - 1), Math.max(base * (DRAG_MIN - 1), v));
    guardUntil = performance.now() + RELEASE_GUARD;
    request();
  };

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    dragging = true;
    map.dataset.dragging = '';
    const y0 = e.clientY;
    const from = extra;
    const move = (ev: PointerEvent) => setExtra(from + ev.clientY - y0);
    const up = () => {
      dragging = false;
      delete map.dataset.dragging;
      guardUntil = performance.now() + RELEASE_GUARD;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    setExtra(extra + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP));
  };

  handle.addEventListener('pointerdown', onDown);
  handle.addEventListener('keydown', onKey);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onResize, { passive: true });
  measure();
  document.fonts.ready.then(measure);

  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(resizeTimer);
    handle.removeEventListener('pointerdown', onDown);
    handle.removeEventListener('keydown', onKey);
    removeEventListener('scroll', onScroll);
    removeEventListener('resize', onResize);
  };
}
