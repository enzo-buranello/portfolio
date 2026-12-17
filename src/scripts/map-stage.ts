// About map stage:
// 1. End of page: the last scroll position puts the map centre at the viewport centre (bottom padding set here).
// 2. Arrival: once the page end is reached (map centred), the map opens slightly in height to draw the eye.
//    It is rendered at its full open height once and revealed with a clip (CSS transition), so this never
//    resizes the WebGL canvas or the layout.
// 3. Handle: drag to resize the height by hand; it springs back on the next scroll or page change.
// 4. Settle: a downward scroll that stops just short of the end is carried to it, to finish the gesture.
//    data-open (page end reached) also reveals the map details and the handle.

const GROW = 0.06;
const END_ZONE = 8;
// Only the last part of the page attracts, so the pull never starts too early.
const SNAP_ZONE = 0.2;
const SNAP_IDLE = 140;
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

export function initMapStage(stage: HTMLElement, map: HTMLElement, handle: HTMLElement) {
  const page = document.querySelector<HTMLElement>('.page');
  let base = 0;
  let spare = 0;
  let extra = 0;
  let open = false;
  let dragging = false;
  let guardUntil = 0;
  let frame = 0;
  let resizeTimer = 0;
  let lastY = scrollY;
  let goingDown = false;
  let snapping = false;
  let idleTimer = 0;
  const nativeEnd = 'onscrollend' in window;

  const size = () => {
    map.style.height = `${base + spare + extra}px`;
  };

  const apply = () => {
    frame = 0;
    if (!base) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    const next = max - scrollY <= END_ZONE;
    if (next === open) return;
    open = next;
    stage.toggleAttribute('data-open', next);
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };

  const measure = () => {
    map.style.height = '';
    extra = 0;
    base = map.offsetHeight;
    spare = reduce.matches ? 0 : Math.round(base * GROW);
    stage.style.setProperty('--spare', `${spare / 2}px`);
    size();
    if (page) {
      page.style.paddingBottom = '';
      const pad = parseFloat(getComputedStyle(page).paddingBottom);
      const end = docTop(stage) + stage.offsetHeight / 2 + innerHeight / 2;
      const gap = end - document.documentElement.scrollHeight;
      page.style.paddingBottom = `${Math.max(MIN_PAD, pad + gap)}px`;
    }
    apply();
  };

  const settle = () => {
    if (snapping) {
      snapping = false;
      return;
    }
    if (dragging || !goingDown || reduce.matches) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    const left = max - scrollY;
    if (left > END_ZONE && left <= innerHeight * SNAP_ZONE) {
      snapping = true;
      scrollTo({ top: max, behavior: 'smooth' });
    }
  };

  const onScroll = () => {
    if (extra && !dragging && performance.now() > guardUntil) {
      extra = 0;
      size();
    }
    const y = scrollY;
    if (y !== lastY) goingDown = y > lastY;
    lastY = y;
    if (!nativeEnd) {
      clearTimeout(idleTimer);
      idleTimer = window.setTimeout(settle, SNAP_IDLE);
    }
    request();
  };
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(measure, RESIZE_DEBOUNCE);
  };

  const setExtra = (v: number) => {
    extra = Math.min(base * (DRAG_MAX - 1), Math.max(base * (DRAG_MIN - 1), v));
    guardUntil = performance.now() + RELEASE_GUARD;
    size();
  };

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    dragging = true;
    stage.dataset.dragging = '';
    const y0 = e.clientY;
    const from = extra;
    let pending = 0;
    const move = (ev: PointerEvent) => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => setExtra(from + ev.clientY - y0));
    };
    const up = () => {
      dragging = false;
      delete stage.dataset.dragging;
      guardUntil = performance.now() + RELEASE_GUARD;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move, { passive: true });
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
  if (nativeEnd) addEventListener('scrollend', settle);
  addEventListener('resize', onResize, { passive: true });
  measure();
  document.fonts.ready.then(measure);

  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(resizeTimer);
    clearTimeout(idleTimer);
    removeEventListener('scrollend', settle);
    handle.removeEventListener('pointerdown', onDown);
    handle.removeEventListener('keydown', onKey);
    removeEventListener('scroll', onScroll);
    removeEventListener('resize', onResize);
  };
}
