// Ask, the portfolio agent (v1). Never opens by itself, keeps nothing between visits.
// Closed: a head peeking at the bottom edge, just right of Contact; it leans toward the pointer (fine pointers only,
// a short lerp that stops once settled) and sleeps while the page scrolls.
// Open: a native popover; fixed questions, a short "think", then a two-line answer pointing to its source.

import { askCopy, askImages, questions, unsureAnswer, type AskState } from '../data/ask';
import { site } from '../data/site';

const GAP = 24;
const LEAN_MAX = 4;
const LERP = 0.1;
const SETTLE = 0.01;
const WAKE = 400;
const THINK = 900;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(pointer: fine)');

export function initAsk() {
  const root = document.querySelector<HTMLElement>('[data-ask]');
  const trigger = root?.querySelector<HTMLButtonElement>('[data-ask-trigger]');
  const pop = root?.querySelector<HTMLElement>('[data-ask-pop]');
  if (!root || !trigger || !pop) return;
  const $ = <T extends HTMLElement>(sel: string) => pop.querySelector<T>(sel)!;

  const img = root.querySelector<HTMLImageElement>('[data-ask-img]')!;
  const lean = root.querySelector<HTMLElement>('[data-ask-lean]')!;
  const openImg = $<HTMLImageElement>('[data-ask-open-img]');
  const anim = $('[data-ask-anim]');
  const start = $('[data-ask-start]');
  const thread = $('[data-ask-thread]');
  const bubble = $('[data-ask-bubble]');
  const thinking = $('[data-ask-thinking]');
  const reply = $('[data-ask-reply]');
  const answer = $('[data-ask-answer]');
  const cta = $<HTMLAnchorElement>('[data-ask-cta]');
  const whyToggle = $<HTMLButtonElement>('[data-ask-why-toggle]');
  const why = $('[data-ask-why]');
  const whyNum = $('[data-ask-why-num]');
  const whyText = $('[data-ask-why-text]');
  const again = $<HTMLButtonElement>('[data-ask-again]');
  const rulesToggle = $<HTMLButtonElement>('[data-ask-rules-toggle]');
  const rulesList = $('[data-ask-rules]');

  // Swap only once the next image is decoded, so the mascot never blinks out. The latest request wins.
  const wanted = new WeakMap<HTMLImageElement, string>();
  const show = (el: HTMLImageElement, state: AskState) => {
    const src = askImages[state];
    wanted.set(el, src);
    if (el.src.endsWith(src)) return;
    const next = new Image();
    next.src = src;
    next
      .decode()
      .catch(() => {})
      .then(() => {
        if (wanted.get(el) === src) el.src = src;
      });
  };

  // All five images, once the page has loaded: later swaps never flash.
  const preload = () => Object.values(askImages).forEach((src) => (new Image().src = src));
  if (document.readyState === 'complete') preload();
  else addEventListener('load', preload, { once: true });

  // Place: right after Contact (same left logic), and the panel above the Contact line.
  const place = () => {
    const contact = document.querySelector<HTMLElement>('[data-contact-trigger]');
    if (!contact) return;
    const r = contact.getBoundingClientRect();
    root.style.setProperty('--ask-left', `${Math.round(r.right + GAP)}px`);
    pop.style.setProperty('--ask-pop-left', `${Math.round(r.left)}px`);
  };
  let placeTimer = 0;
  const onResize = () => {
    clearTimeout(placeTimer);
    placeTimer = window.setTimeout(place, 150);
  };
  place();
  document.fonts?.ready.then(place);
  addEventListener('resize', onResize, { passive: true });
  document.addEventListener('astro:page-load', place);

  // Lean toward the pointer: a lerp that runs only until it settles.
  let target = 0;
  let angle = 0;
  let frame = 0;
  const step = () => {
    angle += (target - angle) * LERP;
    if (Math.abs(target - angle) < SETTLE) angle = target;
    lean.style.transform = `rotate(${angle.toFixed(2)}deg)`;
    frame = angle === target ? 0 : requestAnimationFrame(step);
  };
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || reduce.matches || !fine.matches || root.hasAttribute('data-open')) return;
    const r = lean.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const next = Math.max(-LEAN_MAX, Math.min(LEAN_MAX, (dx / (innerWidth / 2)) * LEAN_MAX));
    if (Math.abs(next - target) < SETTLE) return;
    target = next;
    if (!frame) frame = requestAnimationFrame(step);
  };
  addEventListener('pointermove', onPointer, { passive: true });

  // Asleep while the page scrolls, awake WAKE ms after it stops.
  let wakeTimer = 0;
  let asleep = false;
  const onScroll = () => {
    if (!asleep) {
      asleep = true;
      show(img, 'asleep');
    }
    clearTimeout(wakeTimer);
    wakeTimer = window.setTimeout(() => {
      asleep = false;
      show(img, 'idle');
    }, WAKE);
  };
  addEventListener('scroll', onScroll, { passive: true });

  // Open panel: one answer at a time; closing forgets everything.
  let thinkTimer = 0;
  const play = (state: '' | 'think' | 'answer' | 'unsure') => {
    anim.removeAttribute('data-anim');
    if (!state) return;
    void anim.offsetWidth;
    anim.setAttribute('data-anim', state);
  };
  const reset = () => {
    clearTimeout(thinkTimer);
    play('');
    show(openImg, 'idle');
    start.hidden = false;
    thread.hidden = true;
    reply.hidden = true;
    thinking.hidden = true;
    why.hidden = true;
    whyToggle.setAttribute('aria-expanded', 'false');
  };

  const ask = (id: string) => {
    const q = questions.find((item) => item.id === id);
    if (!q) return;
    start.hidden = true;
    thread.hidden = false;
    reply.hidden = true;
    why.hidden = true;
    whyToggle.setAttribute('aria-expanded', 'false');
    bubble.textContent = q.question;
    thinking.hidden = false;
    show(openImg, 'think');
    play('think');
    clearTimeout(thinkTimer);
    thinkTimer = window.setTimeout(() => {
      thinking.hidden = true;
      answer.textContent = q.unsure ? unsureAnswer : (q.answer ?? '');
      const link = q.unsure ? { label: askCopy.emailCta, href: `mailto:${site.email}` } : q.cta;
      cta.hidden = !link;
      if (link) {
        cta.textContent = link.label;
        cta.href = link.href;
      }
      whyNum.textContent = String(q.rule);
      whyText.textContent = q.why;
      const state = q.unsure ? 'unsure' : 'answer';
      show(openImg, state);
      play(state);
      reply.hidden = false;
    }, THINK);
  };

  pop.addEventListener('click', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-ask-q]');
    if (chip?.dataset.askQ) ask(chip.dataset.askQ);
  });
  whyToggle.addEventListener('click', () => {
    why.hidden = !why.hidden;
    whyToggle.setAttribute('aria-expanded', String(!why.hidden));
  });
  again.addEventListener('click', () => {
    reset();
    pop.querySelector<HTMLElement>('[data-ask-q]')?.focus();
  });
  rulesToggle.addEventListener('click', () => {
    rulesList.hidden = !rulesList.hidden;
    rulesToggle.setAttribute('aria-expanded', String(!rulesList.hidden));
  });
  // Following a source link leaves the panel.
  cta.addEventListener('click', () => {
    if (!cta.href.startsWith('mailto:')) pop.hidePopover();
  });

  pop.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') place();
  });
  pop.addEventListener('toggle', (e) => {
    const open = (e as ToggleEvent).newState === 'open';
    trigger.setAttribute('aria-expanded', String(open));
    root.toggleAttribute('data-open', open);
    if (open) {
      target = 0;
      angle = 0;
      lean.style.transform = '';
      pop.querySelector<HTMLElement>('[data-ask-q]')?.focus();
    } else {
      // Focus back on the button when it was in the panel or lost (Escape, Close).
      const active = document.activeElement;
      if (!active || active === document.body || pop.contains(active)) trigger.focus({ preventScroll: true });
      reset();
      rulesList.hidden = true;
      rulesToggle.setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('astro:before-swap', () => {
    if (pop.matches(':popover-open')) pop.hidePopover();
  });
}
