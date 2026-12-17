// About map stage:
// 1. End of page: the last scroll position puts the map centre at the viewport centre (bottom padding set here).
// 2. Arrival: once the page end is reached (map centred), the map opens slightly in height to draw the eye.
//    It is rendered at its full open height once and revealed with a clip (CSS transition), so this never
//    resizes the WebGL canvas or the layout.
// 3. Handle: drag to resize the height by hand, between a floor and a ceiling that follows the viewport.
//    Past either bound it stretches a little (elastic) and settles back on release. While dragging, the page
//    scrolls by half the change so the map grows around its centre. It springs back on the next scroll or page change.
// 4. Settle: a downward scroll that stops just short of the end is carried to it, to finish the gesture.
//    data-open (page end reached) also reveals the map details and the handle.

const GROW = 0.06;
const END_ZONE = 8;
// Only the last part of the page attracts, so the pull never starts too early.
const SNAP_ZONE = 0.2;
const SNAP_IDLE = 140;
const DRAG_MIN = 0.6;
// Ceiling: never more than this share of the base height, and always this much viewport left above and below.
const DRAG_MAX = 1.35;
const VIEW_MARGIN = 96;
// Elastic past a bound: a quarter of the overshoot, up to this many px.
const RUBBER = 0.25;
const RUBBER_MAX = 24;
const KEY_STEP = 16;
const MIN_PAD = 40;
const RELEASE_GUARD = 250;
// Covers the elastic settle (--t-map) plus its smooth compensating scroll.
const SETTLE_GUARD = 700;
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
  let minExtra = 0;
  let maxExtra = 0;
  let lastY = scrollY;
  let goingDown = false;
  let snapping = false;
  let idleTimer = 0;
  const nativeEnd = 'onscrollend' in window;

  const size = () => {
    map.style.height = `${base + spare + extra}px`;
    handle.setAttribute('aria-valuenow', String(Math.round(base + extra)));
  };

  const apply = () => {
    frame = 0;
    if (!base) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    // Kept open while the map is resized by hand: the page grows under it, but the visitor has not left the end.
    const next = dragging || extra !== 0 ? open : max - scrollY <= END_ZONE;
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
    const maxH = Math.max(base, Math.min(base * DRAG_MAX, innerHeight - 2 * VIEW_MARGIN));
    minExtra = Math.round(base * DRAG_MIN) - base;
    maxExtra = Math.round(maxH) - base;
    handle.setAttribute('aria-valuemin', String(base + minExtra));
    handle.setAttribute('aria-valuemax', String(base + maxExtra));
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
    // Never after a manual resize: that scroll was the map growing around its centre, not the reader.
    if (dragging || extra !== 0 || !goingDown || reduce.matches) return;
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

  const clamp = (v: number) => Math.min(maxExtra, Math.max(minExtra, v));
  const rubber = (v: number) => {
    if (v > maxExtra) return maxExtra + Math.min(RUBBER_MAX, (v - maxExtra) * RUBBER);
    if (v < minExtra) return minExtra - Math.min(RUBBER_MAX, (minExtra - v) * RUBBER);
    return v;
  };
  const setExtra = (v: number) => {
    extra = v;
    guardUntil = performance.now() + RELEASE_GUARD;
    size();
  };

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    dragging = true;
    stage.dataset.dragging = '';
    document.body.dataset.resizing = '';
    // Anchored to the page, not the viewport: the compensating scroll must not feed back into the drag.
    const y0 = e.clientY + scrollY;
    const from = extra;
    const centre = !reduce.matches;
    let pending = 0;
    const move = (ev: PointerEvent) => {
      const y = ev.clientY;
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        const before = extra;
        setExtra(rubber(from + y + scrollY - y0));
        // Grow around the centre: scroll by half the change so the map stays centred on screen.
        if (centre) scrollBy(0, (extra - before) / 2);
      });
    };
    const up = () => {
      cancelAnimationFrame(pending);
      dragging = false;
      delete stage.dataset.dragging;
      delete document.body.dataset.resizing;
      guardUntil = performance.now() + RELEASE_GUARD;
      // Back inside the bounds with the CSS height transition (--t-map), still growing around the centre.
      const settled = clamp(extra);
      if (settled !== extra) {
        const delta = settled - extra;
        setExtra(settled);
        guardUntil = performance.now() + SETTLE_GUARD;
        if (centre) scrollBy({ top: delta / 2, behavior: 'smooth' });
      }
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
    setExtra(clamp(extra + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP)));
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
    delete document.body.dataset.resizing;
  };
}
