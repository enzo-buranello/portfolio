// Fixed fog: top fades in once scrolled, bottom fades out on the last px so the contacts stay sharp.
const TOP_AFTER = 24;
const BOTTOM_BEFORE = 40;

export function initFog() {
  let frame = 0;
  const update = () => {
    frame = 0;
    const max = document.documentElement.scrollHeight - innerHeight;
    document.querySelector('.fog-top')?.toggleAttribute('data-on', scrollY >= TOP_AFTER);
    document.querySelector('.fog-bottom')?.toggleAttribute('data-on', max - scrollY > BOTTOM_BEFORE);
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request, { passive: true });
  document.addEventListener('astro:page-load', request);
  request();
}
