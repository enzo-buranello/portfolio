// Ask's opening effect, "Signature": a ripple leaves the mascot and bends the page (.shell), a fog follows its front,
// the page steps back a hair, and the panel opens as the front passes under it. Once open, the pointer wipes the fog
// like mist on glass. Closing pulls the fog back into the mascot.
// Per frame it only writes SVG attributes and the fog's mask; every value lives in tokens.css (--ask-*).

const SVG_MAP = 384;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(pointer: fine)');
// Safari (and every iOS browser) does not render SVG filters with feImage on HTML: everything plays but the ripple.
const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);

/** One sharp front and two fading echoes; each is the derivative of a gaussian, which bends like a lens. */
function rippleMap() {
  const lens = (d: number, c: number, s: number) => {
    const u = (d - c) / s;
    return -u * Math.exp(-u * u) * 2.33;
  };
  const profile = (d: number) =>
    Math.max(-1, Math.min(1, lens(d, 0.9, 0.05) + 0.38 * lens(d, 0.74, 0.045) + 0.14 * lens(d, 0.6, 0.04)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SVG_MAP;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(SVG_MAP, SVG_MAP);
  const half = SVG_MAP / 2;
  for (let y = 0; y < SVG_MAP; y++)
    for (let x = 0; x < SVG_MAP; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const d = Math.hypot(dx, dy);
      const w = d > 0 && d < 1 ? profile(d) * Math.min(1, (1 - d) / 0.04) : 0;
      const i = (y * SVG_MAP + x) * 4;
      image.data[i] = 128 + (d ? (127 * w * dx) / d : 0);
      image.data[i + 1] = 128 + (d ? (127 * w * dy) / d : 0);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

type Parts = { peek: HTMLElement; img: HTMLElement; panel: HTMLElement };

export function initSignature({ peek, img, panel }: Parts) {
  const fog = document.querySelector<HTMLElement>('#ask-fog')!;
  const filter = document.querySelector<SVGFilterElement>('#ask-ripple')!;
  const map = document.querySelector<SVGFEImageElement>('#ask-ripple-map')!;
  const disp = document.querySelector<SVGFEDisplacementMapElement>('#ask-ripple-disp')!;
  if (!webkit) map.setAttribute('href', rippleMap());

  // The page swaps .shell on navigation: always look it up.
  const shell = () => document.querySelector<HTMLElement>('.shell');
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const num = (name: string) => parseFloat(token(name)) || 0;
  /** A duration in ms, however the CSS minifier wrote it (1000ms or 1s). */
  const ms = (name: string) => num(name) * (/[\d.]s$/.test(token(name)) ? 1000 : 1);

  // Older Safari only knows the prefixed property, which the CSS minifier drops.
  fog.style.setProperty('-webkit-backdrop-filter', token('--ask-fog-filter'));

  // idle: closed. wave: the ripple is running. open: settled, the pointer can wipe the fog.
  let phase: 'idle' | 'wave' | 'open' = 'idle';
  let frame = 0;
  let backTimer = 0;
  let fade: Animation | null = null;
  let edge = 0; // outer radius of the fog right now
  let pending: (() => void) | null = null; // opens the panel, until it has

  const setMask = (value: string) => {
    fog.style.setProperty('-webkit-mask-image', value);
    fog.style.setProperty('mask-image', value);
  };
  const setDisc = (x: number, y: number, inner: number, outer: number) =>
    setMask(`radial-gradient(circle at ${x}px ${y}px, #000 ${Math.max(0, inner)}px, transparent ${Math.max(1, outer)}px)`);

  const origin = () => {
    const r = peek.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = innerHeight - num('--ask-wave-rise');
    const max = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + num('--ask-wave-reach');
    return { x, y, max };
  };

  /** Distance from the origin to the panel's top edge. The closed popover has no box: lay it out unseen, once. */
  const panelDistance = (y: number) => {
    panel.style.visibility = 'hidden';
    panel.style.display = 'block';
    const { top } = panel.getBoundingClientRect();
    panel.style.display = '';
    panel.style.visibility = '';
    return Math.max(0, y - top);
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(backTimer);
    frame = 0;
    pending = null;
    fade?.cancel();
    fade = null;
    shell()?.style.removeProperty('filter');
    disp.setAttribute('scale', '0');
  };

  // ── The page steps back ─────────────────────────────────────────────────────
  const stepBack = (x: number, y: number) => {
    const el = shell();
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.transformOrigin = `${x - r.left}px ${y - r.top}px`;
    return () => (el.style.transform = `scale(${token('--ask-back')})`);
  };
  const stepForward = (instant: boolean) => {
    const el = shell();
    if (!el) return;
    el.style.transform = '';
    if (!instant) return;
    // Focus mode measures the page right after this: no transition in the way.
    el.style.transition = 'none';
    requestAnimationFrame(() => (el.style.transition = ''));
  };

  // ── Mist: the pointer wipes the fog ─────────────────────────────────────────
  let pointer: { x: number; y: number } | null = null;
  let mistFrame = 0;
  const mist = () => {
    mistFrame = 0;
    if (phase !== 'open' || !pointer || !fine.matches || reduce.matches) return;
    const { x, y } = pointer;
    setMask(
      `radial-gradient(circle at ${x}px ${y}px, transparent 0, transparent ${num('--ask-mist-clear')}px, #000 ${num('--ask-mist-edge')}px)`,
    );
  };
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      pointer = { x: e.clientX, y: e.clientY };
      if (phase === 'open' && !mistFrame) mistFrame = requestAnimationFrame(mist);
    },
    { passive: true },
  );

  const settle = () => {
    phase = 'open';
    setMask('none');
    mist();
  };

  const fadeFog = (from: number, to: number) => {
    fog.style.opacity = String(to);
    // Web Animations: the global reduced-motion rule only switches CSS transitions off.
    fade = fog.animate([{ opacity: from }, { opacity: to }], { duration: ms('--t-ask-fog'), easing: 'linear' });
  };

  // The filter works in .shell's own coordinates, and only on what is on screen (case studies are long).
  const frameFilter = (left: number, top: number) => {
    filter.setAttribute('x', String(-left));
    filter.setAttribute('y', String(-top));
    filter.setAttribute('width', String(innerWidth));
    filter.setAttribute('height', String(innerHeight));
  };
  const frameMap = (x: number, y: number, radius: number) => {
    const size = String(Math.max(1, 2 * radius));
    map.setAttribute('x', String(x - radius));
    map.setAttribute('y', String(y - radius));
    map.setAttribute('width', size);
    map.setAttribute('height', size);
  };

  /** The full opening. openPanel runs when the front passes under the panel's top edge. */
  const play = (openPanel: () => void) => {
    stop();
    phase = 'wave';
    pending = openPanel;

    const ease = token('--ease-ask-press');
    img.animate(
      [
        { transform: 'none', easing: ease },
        { transform: `scale(${token('--ask-press')})`, offset: 0.45, easing: ease },
        { transform: 'none' },
      ],
      { duration: ms('--t-ask-press') },
    );

    // Every measure happens here, before the first frame.
    const { x, y, max } = origin();
    const reach = panelDistance(y);
    const duration = ms('--ask-wave');
    const soft = num('--ask-wave-soft');
    const strength = num('--ask-wave-strength');
    const latest = num('--ask-panel-latest');
    const el = shell();
    const box = el?.getBoundingClientRect();
    const left = box?.left ?? 0;
    const pageTop = (box?.top ?? 0) + scrollY;
    const back = stepBack(x, y);
    const ripple = !webkit && !!el;

    edge = 0;
    setDisc(x, y, 0, 0);
    fog.style.opacity = '1';
    backTimer = window.setTimeout(() => back?.(), duration * num('--ask-back-at'));

    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - t0) / duration));
      const e = 1 - (1 - p) ** 5;
      const radius = e * max;
      if (ripple) {
        const top = pageTop - scrollY;
        frameFilter(left, top);
        frameMap(x - left, y - top, radius);
        disp.setAttribute('scale', String(strength * (1 - p) ** 1.1));
        if (!el.style.filter) el.style.filter = 'url(#ask-ripple)';
      }
      edge = radius + soft * e;
      setDisc(x, y, edge - soft, edge);
      if (pending && (0.95 * radius >= reach || p >= latest)) {
        const open = pending;
        pending = null;
        open();
      }
      if (p < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      frame = 0;
      el?.style.removeProperty('filter');
      disp.setAttribute('scale', '0');
      settle();
    };
    frame = requestAnimationFrame(step);
  };

  /** Fog without the wave: reduced motion, or the panel coming back after focus mode. */
  const appear = () => {
    stop();
    setMask('none');
    fadeFog(0, 1);
    if (!reduce.matches) {
      const { x, y } = origin();
      stepBack(x, y)?.();
    }
    settle();
  };

  /** Pulls the fog back into the mascot. instant: the page is back in place at once (focus mode, page change). */
  const close = (instant = false) => {
    if (phase === 'idle') return;
    const settled = phase === 'open';
    stop();
    phase = 'idle';
    stepForward(instant);
    if (reduce.matches) {
      setMask('none');
      fadeFog(1, 0);
      return;
    }
    const { x, y, max } = origin();
    // Closed mid-wave: leave from where the front is, not from the far corner.
    const from = settled ? max : Math.min(max, edge);
    const duration = ms('--t-ask-retract');
    const soft = num('--ask-wave-soft');
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - t0) / duration));
      const radius = (1 - p * p) * from;
      setDisc(x, y, radius - soft, radius);
      if (p < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      frame = 0;
      fog.style.opacity = '0';
      setMask('none');
    };
    frame = requestAnimationFrame(step);
  };

  // The very first blur, mask and ripple make the GPU compile their shaders, which would freeze the first wave for a
  // few frames. Draw them once, too faint to see, when the pointer reaches the mascot.
  let warm = false;
  const warmUp = () => {
    if (warm || phase !== 'idle' || frame || reduce.matches) return;
    warm = true;
    const { x, y, max } = origin();
    setDisc(x, y, max / 2 - num('--ask-wave-soft'), max / 2);
    fog.style.opacity = '0.01';
    const el = shell();
    if (!webkit && el) {
      // Same size as a wave halfway through, bending by a hundredth of a pixel.
      const { left, top } = el.getBoundingClientRect();
      frameFilter(left, top);
      frameMap(x - left, y - top, max / 2);
      disp.setAttribute('scale', '0.01');
      el.style.filter = 'url(#ask-ripple)';
    }
    let frames = 3;
    const step = () => {
      if (frames--) {
        frame = requestAnimationFrame(step);
        return;
      }
      frame = 0;
      el?.style.removeProperty('filter');
      disp.setAttribute('scale', '0');
      fog.style.opacity = '0';
      setMask('none');
    };
    frame = requestAnimationFrame(step);
  };

  return {
    play,
    warmUp,
    appear,
    close,
    /** The wave has left but the panel is not open yet. */
    isOpening: () => !!pending,
    isIdle: () => phase === 'idle',
  };
}
