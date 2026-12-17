// Fallback for browsers without scroll-driven animations: same curve as the CSS.
export function initRevealFallback() {
  if (CSS.supports('animation-timeline: view()')) return () => {};
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const from = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--reveal-from'));
  let items: HTMLElement[] = [];
  let frame = 0;
  const update = () => {
    frame = 0;
    const vh = innerHeight;
    for (const el of items) {
      if (reduce.matches) {
        el.style.opacity = '';
        continue;
      }
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (vh - r.top) / (0.4 * (vh + r.height))));
      el.style.opacity = String(from + (1 - from) * p);
    }
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request, { passive: true });
  return () => {
    items = [...document.querySelectorAll<HTMLElement>('.reveal, .prose > *')];
    update();
  };
}
