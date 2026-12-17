const reduce = matchMedia('(prefers-reduced-motion: reduce)');

export function initCards() {
  document.querySelectorAll<HTMLAnchorElement>('[data-card]').forEach((card) => {
    const video = card.querySelector<HTMLVideoElement>('[data-video]');
    if (!video) return;
    const play = () => !reduce.matches && video.play().catch(() => {});
    const stop = () => video.pause();
    card.addEventListener('pointerenter', play);
    card.addEventListener('focus', play);
    card.addEventListener('pointerleave', stop);
    card.addEventListener('blur', stop);
  });
}
