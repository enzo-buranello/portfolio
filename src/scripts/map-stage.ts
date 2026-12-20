// About map stage:
// 1. End of page: the last scroll position puts the map centre at the viewport centre (bottom padding set here).
// 2. Arrival: once the page end is reached (map centred), the map opens slightly in height to draw the eye.
// 3. Handle: drag to resize the height by hand, between a floor and a ceiling that follows the viewport.
//    Past either bound it stretches with growing resistance and springs back on release.
//    It returns to the base size on the next scroll or page change.
// 4. Settle: a downward scroll that stops just short of the end is carried to it, to finish the gesture.
//    data-open (page end reached) also reveals the map details and the handle.
//
// Nothing here changes layout once measured. The map is rendered once at its largest height (ceiling plus
// the elastic room), centred on the stage, and a symmetric clip shows part of it: --clip is the hidden band
// on each side. The content above and below moves aside with a translate (--dy). Both variables are written
// once per frame on the scope (the page block holding the map) and animate as registered <length> properties.

const GROW = 0.06;
const END_ZONE = 8;
// Only the last part of the page attracts, so the pull never starts too early.
const SNAP_ZONE = 0.2;
const SNAP_IDLE = 140;
const DRAG_MIN = 0.6;
// Ceiling: never more than this share of the base height, and always this much viewport left above and below.
const DRAG_MAX = 1.35;
const VIEW_MARGIN = 96;
// Elastic past a bound (iOS-like): the further it is pulled, the more it resists, never stopping dead.
// Also the room rendered beyond the ceiling, so the stretch is never cut.
const RUBBER_D = 60;
const RUBBER_K = 0.55;
const KEY_STEP = 16;
const MIN_PAD = 40;
const RELEASE_GUARD = 250;
// Longest transition on --clip/--dy (opening, 600 ms): moving blocks stay promoted this long.
const MOVE_HOLD = 650;
const RESIZE_DEBOUNCE = 150;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');

function docTop(el: HTMLElement) {
  let y = 0;
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) y += n.offsetTop;
  return y;
}

const rubber = (over: number) => RUBBER_D * (1 - 1 / ((over * RUBBER_K) / RUBBER_D + 1));

export function initMapStage(stage: HTMLElement, map: HTMLElement, handle: HTMLElement) {
  const page = document.querySelector<HTMLElement>('.page');
  const scope = stage.closest<HTMLElement>('[data-map-scope]') ?? stage;
  let base = 0;
  let spare = 0;
  let full = 0;
  // Visible height bounds; extra: hand-set change from the resting height, raw (before the elastic).
  let minH = 0;
  let maxH = 0;
  let extra = 0;
  let open = false;
  let dragging = false;
  let stretched = false;
  let guardUntil = 0;
  let frame = 0;
  let drawFrame = 0;
  let resizeTimer = 0;
  let moveTimer = 0;
  let springTimer = 0;
  let idleTimer = 0;
  let lastY = scrollY;
  let goingDown = false;
  let snapping = false;
  const nativeEnd = 'onscrollend' in window;

  const rest = () => base + (open ? spare : 0);
  const visible = (raw: number) => {
    const h = rest() + raw;
    if (h > maxH) return maxH + rubber(h - maxH);
    if (h < minH) return minH - rubber(minH - h);
    return h;
  };
  const clamp = (raw: number) => Math.min(maxH, Math.max(minH, rest() + raw)) - rest();

  // The one write per frame, on the scope.
  const draw = () => {
    drawFrame = 0;
    if (!base) return;
    const h = visible(extra);
    scope.style.setProperty('--clip', `${(full - h) / 2}px`);
    scope.style.setProperty('--dy', `${extra ? (h - rest()) / 2 : 0}px`);
    handle.setAttribute('aria-valuenow', String(Math.round(Math.min(maxH, Math.max(minH, h)))));
    const out = h > maxH + 0.5 || h < minH - 0.5;
    if (out !== stretched) {
      stretched = out;
      stage.toggleAttribute('data-stretched', out);
    }
  };
  const requestDraw = () => {
    if (!drawFrame) drawFrame = requestAnimationFrame(draw);
  };
  // Moving blocks are promoted to their own layers only while something moves.
  const moving = () => {
    scope.setAttribute('data-map-moving', '');
    clearTimeout(moveTimer);
    moveTimer = window.setTimeout(() => {
      if (!dragging) scope.removeAttribute('data-map-moving');
    }, MOVE_HOLD);
  };

  const apply = () => {
    frame = 0;
    if (!base) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    const next = max - scrollY <= END_ZONE;
    if (next === open) return;
    open = next;
    stage.toggleAttribute('data-open', next);
    moving();
    draw();
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };

  const measure = () => {
    base = stage.offsetHeight;
    if (!base) return;
    spare = reduce.matches ? 0 : Math.round(base * GROW);
    maxH = Math.round(Math.max(base + spare, Math.min(base * DRAG_MAX, innerHeight - 2 * VIEW_MARGIN)));
    minH = Math.round(base * DRAG_MIN);
    full = maxH + RUBBER_D;
    extra = 0;
    handle.setAttribute('aria-valuemin', String(minH));
    handle.setAttribute('aria-valuemax', String(maxH));
    // Rendered size: the only canvas resizes are here (load, window resize).
    stage.style.setProperty('--full', `${full}px`);
    stage.style.setProperty('--half', `${(full - base) / 2}px`);
    // Hidden band on each side at rest when open, for the map's own framing.
    map.dataset.band = String((full - base - spare) / 2);
    // Jump to the measured state, without animating.
    scope.setAttribute('data-map-instant', '');
    draw();
    void getComputedStyle(scope).getPropertyValue('--clip');
    scope.removeAttribute('data-map-instant');
    if (page) {
      page.style.paddingBottom = '';
      const pad = parseFloat(getComputedStyle(page).paddingBottom);
      const end = docTop(stage) + base / 2 + innerHeight / 2;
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
    // Never fights Ask's own scroll to a block.
    if (dragging || extra !== 0 || !goingDown || reduce.matches || document.documentElement.hasAttribute('data-ask-focus')) return;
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
      moving();
      requestDraw();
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

  // Drag: one at a time, primary button only. Every way out runs the same idempotent end().
  let pointerId = -1;
  let y0 = 0;
  let from = 0;
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    // Button released without a pointerup reaching us (outside the window, a menu, a lost capture).
    if (ev.buttons === 0) {
      end();
      return;
    }
    // The bottom edge follows the pointer 1:1; the map grows on both sides, so twice the distance.
    extra = from + 2 * (ev.clientY - y0);
    guardUntil = performance.now() + RELEASE_GUARD;
    requestDraw();
  };
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) end();
  };
  const end = () => {
    if (!dragging) return;
    dragging = false;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    removeEventListener('blur', end);
    handle.removeEventListener('lostpointercapture', end);
    try {
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    } catch {}
    pointerId = -1;
    cancelAnimationFrame(drawFrame);
    drawFrame = 0;
    delete stage.dataset.dragging;
    delete document.body.dataset.resizing;
    guardUntil = performance.now() + RELEASE_GUARD;
    // Back inside the bounds with the spring (transition set in CSS for data-map-spring).
    const settled = clamp(extra);
    if (settled !== extra) {
      scope.setAttribute('data-map-spring', '');
      clearTimeout(springTimer);
      springTimer = window.setTimeout(() => scope.removeAttribute('data-map-spring'), MOVE_HOLD);
    }
    extra = settled;
    moving();
    draw();
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || dragging || !base) return;
    e.preventDefault();
    // Never reaches the map's own drag-to-pan.
    e.stopPropagation();
    dragging = true;
    pointerId = e.pointerId;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {}
    y0 = e.clientY;
    from = extra;
    stage.dataset.dragging = '';
    document.body.dataset.resizing = '';
    clearTimeout(springTimer);
    scope.removeAttribute('data-map-spring');
    clearTimeout(moveTimer);
    scope.setAttribute('data-map-moving', '');
    addEventListener('pointermove', move, { passive: true });
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
    addEventListener('blur', end);
    handle.addEventListener('lostpointercapture', end);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    extra = clamp(extra + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP));
    guardUntil = performance.now() + RELEASE_GUARD;
    moving();
    requestDraw();
  };

  handle.addEventListener('pointerdown', onDown);
  handle.addEventListener('keydown', onKey);
  addEventListener('scroll', onScroll, { passive: true });
  if (nativeEnd) addEventListener('scrollend', settle);
  addEventListener('resize', onResize, { passive: true });
  measure();
  document.fonts.ready.then(measure);

  return () => {
    end();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(drawFrame);
    clearTimeout(resizeTimer);
    clearTimeout(idleTimer);
    clearTimeout(moveTimer);
    clearTimeout(springTimer);
    removeEventListener('scrollend', settle);
    handle.removeEventListener('pointerdown', onDown);
    handle.removeEventListener('keydown', onKey);
    removeEventListener('scroll', onScroll);
    removeEventListener('resize', onResize);
    delete document.body.dataset.resizing;
  };
}
