// Contact popover: native popover handles outside click, Escape and focus return.
export function initContact() {
  const trigger = document.querySelector<HTMLButtonElement>('[data-contact-trigger]');
  const pop = document.querySelector<HTMLElement>('[data-contact-pop]');
  if (!trigger || !pop) return;

  pop.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return;
    const rect = trigger.getBoundingClientRect();
    pop.style.setProperty('--pop-left', `${rect.left}px`);
    pop.style.setProperty('--pop-bottom', `${innerHeight - rect.top}px`);
  });

  pop.addEventListener('toggle', (event) => {
    const open = (event as ToggleEvent).newState === 'open';
    trigger.setAttribute('aria-expanded', String(open));
    if (open) pop.querySelector<HTMLElement>('button, a')?.focus();
  });

  document.addEventListener('astro:before-swap', () => {
    if (pop.matches(':popover-open')) pop.hidePopover();
  });
}
