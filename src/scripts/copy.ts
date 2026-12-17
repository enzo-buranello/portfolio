let ready = false;

export function initCopy() {
  if (ready) return;
  ready = true;
  document.addEventListener('click', async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-copy]');
    if (!button) return;
    const label = button.querySelector('[data-copy-label]');
    const status = button.parentElement?.querySelector('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(button.dataset.copy!);
    } catch {
      location.href = `mailto:${button.dataset.copy}`;
      return;
    }
    if (label) label.textContent = 'Copied';
    if (status) status.textContent = 'Email address copied';
    button.dataset.copied = '';
    clearTimeout(Number(button.dataset.timer));
    button.dataset.timer = String(
      setTimeout(() => {
        if (label) label.textContent = 'Email';
        if (status) status.textContent = '';
        delete button.dataset.copied;
      }, 1500),
    );
  });
}
