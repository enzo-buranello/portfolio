import { navState } from '../lib/nav-state';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');

const setOpen = (el: Element | null, on: boolean) => {
  if (!el) return;
  el.toggleAttribute('data-open', on);
  el.toggleAttribute('inert', !on);
};
const setCurrent = (el: Element, on: boolean) =>
  on ? el.setAttribute('aria-current', 'page') : el.removeAttribute('aria-current');

function spy(side: HTMLElement, project: string) {
  const links = [...side.querySelectorAll<HTMLAnchorElement>(`[data-sub="${project}"] [data-section]`)];
  const targets = links
    .map((link) => ({ link, el: document.getElementById(link.dataset.section!) }))
    .filter((t): t is { link: HTMLAnchorElement; el: HTMLElement } => !!t.el);
  let frame = 0;
  const update = () => {
    frame = 0;
    const line = innerHeight * 0.4;
    let active = targets[0];
    for (const t of targets) if (t.el.getBoundingClientRect().top <= line) active = t;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) active = targets.at(-1)!;
    for (const t of targets) t.link.toggleAttribute('data-active', t === active);
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request, { passive: true });
  update();
  return () => {
    removeEventListener('scroll', request);
    removeEventListener('resize', request);
    links.forEach((l) => l.removeAttribute('data-active'));
  };
}

/** Wires the nav once; returns a function that syncs it with a pathname. */
export function initNav() {
  const side = document.querySelector<HTMLElement>('.side');
  if (!side) return () => {};
  let stopSpy = () => {};

  side.addEventListener('click', (event) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('[data-section]');
    if (!link || link.pathname !== location.pathname) return;
    const target = document.getElementById(link.dataset.section!);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(history.state, '', link.hash);
  });

  return (pathname = location.pathname) => {
    const state = navState(pathname);
    side.querySelectorAll<HTMLElement>('[data-top]').forEach((a) => setCurrent(a, a.dataset.top === state.top));
    side.querySelectorAll<HTMLElement>('[data-project]').forEach((a) => setCurrent(a, a.dataset.project === state.project));
    setOpen(side.querySelector('[data-sub="work"]'), !!state.project);
    side.querySelectorAll<HTMLElement>('[data-item]').forEach((li) => (li.hidden = li.dataset.item !== state.project));
    side.querySelectorAll<HTMLElement>('.l1 > li > .sub').forEach((s) => setOpen(s, s.dataset.sub === state.project));

    const back = side.querySelector<HTMLAnchorElement>('[data-back]');
    if (back) {
      if (state.back) {
        back.href = state.back.href;
        back.querySelector('[data-back-label]')!.textContent = state.back.label;
      }
      setOpen(back, !!state.back);
      back.toggleAttribute('data-visible', !!state.back);
      back.removeAttribute('data-open');
    }

    stopSpy();
    stopSpy = state.project ? spy(side, state.project) : () => {};
  };
}
