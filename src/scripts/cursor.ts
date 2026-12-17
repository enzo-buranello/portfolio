// Pill cursor that trails the pointer over project cards. Decorative only.

const SETTLE = 0.2;

export function initCursor() {
  const el = document.querySelector<HTMLElement>('[data-cursor]');
  const capable = matchMedia('(hover: hover) and (pointer: fine)');
  if (!el || !capable.matches) return () => {};

  const ic = el.querySelector<HTMLElement>('.ic')!;
  const label = el.querySelector<HTMLElement>('.label')!;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const css = getComputedStyle(document.documentElement);
  const offset = parseFloat(css.getPropertyValue('--cursor-offset')) || 0;
  const lerp = parseFloat(css.getPropertyValue('--cursor-lerp')) || 1;

  let card: HTMLElement | null = null;
  let id = '';
  let px = 0;
  let py = 0;
  let x = 0;
  let y = 0;
  let frame = 0;
  let seen = false;

  const place = () => {
    el.style.translate = `${x}px ${y}px`;
  };

  const tick = () => {
    frame = 0;
    const tx = px + offset;
    const ty = py + offset;
    if (reduce.matches) {
      x = tx;
      y = ty;
    } else {
      x += (tx - x) * lerp;
      y += (ty - y) * lerp;
    }
    if (Math.abs(tx - x) < SETTLE && Math.abs(ty - y) < SETTLE) {
      x = tx;
      y = ty;
    } else {
      frame = requestAnimationFrame(tick);
    }
    place();
  };
  const follow = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const show = (next: HTMLElement) => {
    if (!card) {
      // Appear at the pointer, not from where it last hid.
      x = px + offset;
      y = py + offset;
      place();
    }
    card = next;
    if (next.dataset.id !== id) {
      id = next.dataset.id ?? '';
      label.textContent = next.dataset.label ?? '';
      ic.style.backgroundImage = next.dataset.icon ? `url("${next.dataset.icon}")` : '';
    }
    el.dataset.on = '';
  };
  const hide = () => {
    card = null;
    delete el.dataset.on;
    delete el.dataset.press;
  };

  const update = (target: EventTarget | null) => {
    const next = target instanceof Element ? target.closest<HTMLElement>('[data-card]') : null;
    if (next) show(next);
    else if (card) hide();
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    px = e.clientX;
    py = e.clientY;
    seen = true;
    update(e.target);
    if (card) follow();
  };
  // Scrolling moves cards under a still pointer. One hit test per frame at most.
  let hit = 0;
  const onScroll = () => {
    if (!seen || hit) return;
    hit = requestAnimationFrame(() => {
      hit = 0;
      update(document.elementFromPoint(px, py));
    });
  };
  const onDown = () => {
    if (card && !reduce.matches) el.dataset.press = '';
  };
  const onUp = () => delete el.dataset.press;
  const onLeave = () => {
    seen = false;
    hide();
  };

  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerdown', onDown, { passive: true });
  document.addEventListener('pointerup', onUp, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  addEventListener('scroll', onScroll, { passive: true });

  return () => {
    hide();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(hit);
    frame = 0;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('pointerup', onUp);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    removeEventListener('scroll', onScroll);
  };
}
