// Ask, the portfolio agent (v2). Never opens by itself, keeps nothing between visits (memory only, no storage).
// Closed: a head peeking at the bottom edge, just right of Contact; it leans toward the pointer (fine pointers only,
// a short lerp that stops once settled) and sleeps while the page scrolls.
// Open: a native popover. Three prewritten questions answered locally, then a free field sent to the Worker.
// Focus mode: when an answer points to a block on this page, the page scrolls to it, everything else blurs,
// and the mascot sits by the block with the answer. Any scroll, click, key or touch brings the page back.

import { navigate } from 'astro:transitions/client';
import { askCopy, askImages, questions, unsureAnswer, type AskState } from '../data/ask';
import { site } from '../data/site';
import { stripBase, withBase } from '../lib/url';

const GAP = 24;
const LEAN_MAX = 4;
const LERP = 0.1;
const SETTLE = 0.01;
const WAKE = 400;
const THINK = 900;
const MAX_LEN = 200;
const HISTORY = 3;
const TIMEOUT = 20_000;
const MOBILE = 768;
const SCROLL_MAX = 1500;
const SCROLL_STILL = 6;
const TALL_MARGIN = 96;
const ARRIVE_DELAY = 250;
const GESTURE_MAX = 800;
// Wake-up wave, first open of the session only: the panel opens WAVE_OPEN ms after the wave leaves.
const WAVE_KEY = 'ask-woke';
const WAVE_OPEN = 250;
const WAVE_CLEANUP = 1300;
const ASK_URL = import.meta.env.PUBLIC_ASK_URL as string | undefined;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(pointer: fine)');
const html = document.documentElement;

type Reply = {
  text: string;
  state: 'answer' | 'unsure' | 'offtopic' | 'limited' | 'offline';
  rule: number;
  why: string;
  cta?: { label: string; href: string };
  anchor?: string | null;
  page?: string | null;
  followup?: string | null;
};

/** Page slug as the Worker and ask-context.json name it: work, about, lab, work/<id>. */
const currentPage = () => stripBase(location.pathname).replace(/^\/|\/$/g, '') || 'work';
const pageUrl = (page: string) => withBase(page === 'work' ? '/' : `/${page}/`);

export function initAsk() {
  const root = document.querySelector<HTMLElement>('[data-ask]');
  const trigger = root?.querySelector<HTMLButtonElement>('[data-ask-trigger]');
  const pop = root?.querySelector<HTMLElement>('[data-ask-pop]');
  if (!root || !trigger || !pop) return;
  const $ = <T extends HTMLElement>(sel: string, scope: ParentNode = pop) => scope.querySelector<T>(sel)!;

  const img = $<HTMLImageElement>('[data-ask-img]', root);
  const lean = $('[data-ask-lean]', root);
  const openImg = $<HTMLImageElement>('[data-ask-open-img]');
  const anim = $('[data-ask-anim]');
  const body = $('[data-ask-body]');
  const intro = $('[data-ask-intro]');
  const thread = $('[data-ask-thread]');
  const chips = $('[data-ask-chips]');
  const form = $<HTMLFormElement>('[data-ask-form]');
  const input = $<HTMLInputElement>('[data-ask-input]');
  const tpl = $<HTMLTemplateElement>('[data-ask-tpl]');
  const rulesToggle = $<HTMLButtonElement>('[data-ask-rules-toggle]');
  const rulesList = $('[data-ask-rules]');
  const guide = $('[data-ask-guide]', root);
  const guideMascot = $('[data-ask-guide-mascot]', root);
  const guideJump = $('[data-ask-guide-jump]', root);
  const guideText = $('[data-ask-guide-text]', root);
  const isOpen = () => pop.matches(':popover-open');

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
    placeTimer = window.setTimeout(() => {
      place();
      if (focus?.shown && !guide.hidden) layoutGuide(focus);
    }, 150);
  };
  place();
  document.fonts?.ready.then(place);
  addEventListener('resize', onResize, { passive: true });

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

  const play = (state: '' | 'think' | 'answer' | 'unsure') => {
    anim.removeAttribute('data-anim');
    if (!state) return;
    void anim.offsetWidth;
    anim.setAttribute('data-anim', state);
  };

  // ── Conversation ────────────────────────────────────────────────────────────
  // Kept in memory for the visit (the element persists across pages); nothing is stored.
  const memory: { q: string; a: string }[] = [];
  let pending = false;

  const setBusy = (on: boolean) => {
    pending = on;
    input.disabled = on;
    thread.querySelectorAll<HTMLButtonElement>('[data-follow]').forEach((b) => (b.disabled = on));
  };

  const begin = (question: string) => {
    chips.hidden = true;
    intro.hidden = true;
    const turn = tpl.content.firstElementChild!.cloneNode(true) as HTMLElement;
    turn.querySelector('[data-q]')!.textContent = question;
    thread.append(turn);
    body.scrollTop = body.scrollHeight;
    setBusy(true);
    show(openImg, 'think');
    play('think');
    return turn;
  };

  const finish = (turn: HTMLElement, question: string, r: Reply) => {
    setBusy(false);
    turn.querySelector<HTMLElement>('[data-thinking]')!.hidden = true;
    turn.querySelector('[data-a]')!.textContent = r.text;
    turn.querySelector('[data-why-num]')!.textContent = String(r.rule);
    turn.querySelector('[data-why-text]')!.textContent = r.why;

    const cta = turn.querySelector<HTMLAnchorElement>('[data-cta]')!;
    const toEnzo = r.state === 'unsure' || r.state === 'limited' || r.state === 'offline';
    const anchor = !toEnzo && r.anchor && r.page ? r.anchor : null;
    const link = toEnzo
      ? { label: askCopy.emailCta, href: `mailto:${site.email}` }
      : anchor
        ? { label: askCopy.showMe, href: `${pageUrl(r.page!)}?ask=${encodeURIComponent(anchor)}` }
        : r.cta;
    cta.hidden = !link;
    if (link) {
      cta.textContent = link.label;
      cta.href = link.href;
    }
    if (anchor) {
      cta.dataset.anchor = anchor;
      cta.dataset.page = r.page!;
      cta.dataset.text = r.text;
    }

    const follow = turn.querySelector<HTMLButtonElement>('[data-follow]')!;
    follow.hidden = !r.followup;
    if (r.followup) follow.textContent = r.followup;

    const face = toEnzo ? 'unsure' : 'answer';
    show(openImg, face);
    play(face);
    turn.querySelector<HTMLElement>('[data-reply]')!.hidden = false;
    body.scrollTop = body.scrollHeight;

    if (r.state === 'answer' || r.state === 'offtopic') {
      memory.push({ q: question, a: r.text });
      if (memory.length > HISTORY) memory.shift();
    }

    // The block is on this page: show it right away. Otherwise "Show me →" leads there.
    if (anchor && r.page === currentPage() && anchorEls(anchor).length) startFocus(anchor, r.text, isOpen());
    else if (isOpen()) input.focus({ preventScroll: true });
  };

  const askLocal = (id: string) => {
    const q = questions.find((item) => item.id === id);
    if (!q || pending) return;
    const turn = begin(q.question);
    window.setTimeout(() => {
      finish(turn, q.question, {
        text: q.unsure ? unsureAnswer : (q.answer ?? ''),
        state: q.unsure ? 'unsure' : 'answer',
        rule: q.rule,
        why: q.why,
        cta: q.cta,
      });
    }, THINK);
  };

  const askFree = async (raw: string) => {
    const question = raw.trim().slice(0, MAX_LEN);
    if (!question || pending) return;
    const turn = begin(question);
    const started = performance.now();
    let reply: Reply;
    try {
      if (!ASK_URL) throw new Error('no endpoint');
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), TIMEOUT);
      const res = await fetch(ASK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, page: currentPage(), history: memory }),
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer));
      if (res.status === 429) {
        reply = { text: askCopy.limited, state: 'limited', rule: 4, why: askCopy.limitedWhy };
      } else {
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as Reply;
        if (!data?.text) throw new Error('empty');
        reply = data;
      }
    } catch {
      // Fails quietly: no error shown, just Ask handing over to Enzo.
      reply = { text: askCopy.offline, state: 'offline', rule: 4, why: askCopy.offlineWhy };
    }
    // Never faster than a local answer: the "think" stays readable.
    const wait = Math.max(0, THINK - (performance.now() - started));
    window.setTimeout(() => finish(turn, question, reply), wait);
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = input.value;
    if (!value.trim() || pending) return;
    input.value = '';
    askFree(value);
  });

  pop.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const chip = el.closest<HTMLElement>('[data-ask-q]');
    if (chip?.dataset.askQ) return askLocal(chip.dataset.askQ);
    const follow = el.closest<HTMLButtonElement>('[data-follow]');
    if (follow) {
      if (!follow.disabled) askFree(follow.textContent ?? '');
      return;
    }
    const whyToggle = el.closest<HTMLButtonElement>('[data-why-toggle]');
    if (whyToggle) {
      const why = whyToggle.nextElementSibling as HTMLElement;
      why.hidden = !why.hidden;
      whyToggle.setAttribute('aria-expanded', String(!why.hidden));
      return;
    }
    const cta = el.closest<HTMLAnchorElement>('[data-cta]');
    if (!cta || cta.href.startsWith('mailto:')) return;
    const anchor = cta.dataset.anchor;
    e.preventDefault();
    if (anchor && cta.dataset.page === currentPage() && anchorEls(anchor).length) {
      startFocus(anchor, cta.dataset.text ?? '', true);
      return;
    }
    // Another page (or a prewritten answer's source): go there. A block is shown on arrival, then the panel returns.
    arrival = anchor ? { anchor, text: cta.dataset.text ?? '' } : null;
    navigate(cta.href);
  });

  rulesToggle.addEventListener('click', () => {
    rulesList.hidden = !rulesList.hidden;
    rulesToggle.setAttribute('aria-expanded', String(!rulesList.hidden));
  });

  // ── Panel ───────────────────────────────────────────────────────────────────
  // folding: Ask closes or reopens the panel itself (focus mode), so nothing is reset and focus stays put.
  let folding = false;
  const fold = (open: boolean) => {
    folding = true;
    if (open) pop.showPopover();
    else pop.hidePopover();
    folding = false;
  };
  pop.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') place();
  });
  // ── Wake-up wave ─────────────────────────────────────────────────────────────
  // The first click of the session on the mascot sends a ring through the page, the head hops, and the panel
  // follows WAVE_OPEN ms later. Never again in this tab (sessionStorage), never under reduced motion.
  const peekEl = $('[data-ask-peek]', root);
  const woke = () => {
    try {
      return sessionStorage.getItem(WAVE_KEY) === '1';
    } catch {
      return true;
    }
  };
  const canWave = () =>
    !reduce.matches &&
    CSS.supports('(backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))') &&
    'registerProperty' in CSS;
  const wave = () => {
    const r = peekEl.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = innerHeight - r.height / 2;
    const el = document.createElement('div');
    el.className = 'ask-wave';
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--ask-wave-x', `${x}px`);
    el.style.setProperty('--ask-wave-y', `${y}px`);
    el.style.setProperty('--ask-wave-end', `${Math.ceil(Math.hypot(innerWidth, innerHeight))}px`);
    document.body.append(el);
    let gone = false;
    const remove = () => {
      if (gone) return;
      gone = true;
      el.remove();
    };
    el.addEventListener('animationend', (e) => e.animationName.includes('fade') && remove());
    window.setTimeout(remove, WAVE_CLEANUP);
    peekEl.removeAttribute('data-jump');
    void peekEl.offsetWidth;
    peekEl.setAttribute('data-jump', '');
    peekEl.addEventListener('animationend', () => peekEl.removeAttribute('data-jump'), { once: true });
  };
  trigger.addEventListener('click', (e) => {
    if (isOpen() || woke() || !canWave()) return;
    try {
      sessionStorage.setItem(WAVE_KEY, '1');
    } catch {
      return;
    }
    // Cancels the popovertarget toggle: the panel opens on the wave's beat instead.
    e.preventDefault();
    wave();
    window.setTimeout(() => {
      if (!isOpen()) pop.showPopover();
    }, WAVE_OPEN);
  });

  pop.addEventListener('toggle', (e) => {
    const open = (e as ToggleEvent).newState === 'open';
    trigger.setAttribute('aria-expanded', String(open));
    root.toggleAttribute('data-open', open);
    if (open) {
      target = 0;
      angle = 0;
      lean.style.transform = '';
      body.scrollTop = body.scrollHeight;
      const first = chips.hidden ? input : pop.querySelector<HTMLElement>('[data-ask-q]');
      first?.focus({ preventScroll: true });
    } else if (!folding) {
      // Focus back on the button when it was in the panel or lost (Escape, Close).
      const active = document.activeElement;
      if (!active || active === document.body || pop.contains(active)) trigger.focus({ preventScroll: true });
      play('');
      show(openImg, 'idle');
      rulesList.hidden = true;
      rulesToggle.setAttribute('aria-expanded', 'false');
    }
  });

  // ── Focus mode ──────────────────────────────────────────────────────────────
  type Focus = { els: HTMLElement[]; reopen: boolean; shown: boolean };
  let focus: Focus | null = null;
  let scrolling = false;
  let arrival: { anchor: string; text: string } | null = null;
  let leaveTimer = 0;
  let backTimer = 0;
  let gestureTimer = 0;

  /** A block, or for a case-study section (<project>-<heading id>), its heading and everything up to the next one. */
  function anchorEls(id: string) {
    let el = document.querySelector<HTMLElement>(`[data-ask-anchor="${CSS.escape(id)}"]`);
    const sections = document.querySelector<HTMLElement>('[data-ask-sections]');
    const project = sections?.dataset.askSections;
    if (!el && sections && project && id.startsWith(`${project}-`))
      el = sections.querySelector<HTMLElement>(`:scope > h2[id="${CSS.escape(id.slice(project.length + 1))}"]`);
    if (!el) return [];
    const els = [el];
    if (el.tagName === 'H2')
      for (let n = el.nextElementSibling; n && n.tagName !== 'H2'; n = n.nextElementSibling) els.push(n as HTMLElement);
    return els;
  }

  const union = (els: HTMLElement[]) => {
    const rs = els.map((e) => e.getBoundingClientRect());
    const top = Math.min(...rs.map((r) => r.top));
    const bottom = Math.max(...rs.map((r) => r.bottom));
    const left = Math.min(...rs.map((r) => r.left));
    return { top, bottom, left, height: bottom - top };
  };

  // Everything but the block, its ancestors and Ask: the siblings along the path from <body> to the block.
  // Fixed elements inside the nav (Contact, [data-ask-split]) are dimmed on their own, so a filter never lands on
  // their ancestors (a filtered ancestor would make them jump).
  const SKIP = '[data-ask], script, style, template, link, .fog, .skip, astro-dev-toolbar';
  const dimSet = (els: HTMLElement[]) => {
    const pins = [...els, ...document.querySelectorAll<HTMLElement>('[data-ask-split]')];
    const keep = new Set<Element>();
    for (const p of pins) for (let e: Element | null = p; e && e !== document.body; e = e.parentElement) keep.add(e);
    const out: HTMLElement[] = [];
    for (const parent of [document.body, ...keep]) {
      if (pins.includes(parent as HTMLElement)) continue;
      for (const c of parent.children) if (!keep.has(c) && c instanceof HTMLElement && !c.matches(SKIP)) out.push(c);
    }
    // Hidden things (the card cursor) stay hidden: the dim opacity must not make them appear.
    for (let i = out.length - 1; i >= 0; i--) if (getComputedStyle(out[i]).opacity === '0') out.splice(i, 1);
    for (const p of pins) if (!els.includes(p)) out.push(p);
    return out;
  };

  const px = (v: string) => parseFloat(getComputedStyle(root).getPropertyValue(v)) || 0;
  const sideRoom = (left: number) => innerWidth >= MOBILE && left - px('--ask-guide-gap') - GAP >= px('--ask-guide-bubble-min');

  // A programmatic scroll is over when it reaches its target, stops moving for a few frames, or runs out of time.
  const scrollDone = (top: number) =>
    new Promise<void>((resolve) => {
      const t0 = performance.now();
      let last = scrollY;
      let still = 0;
      const tick = () => {
        if (Math.abs(scrollY - top) < 1 || performance.now() - t0 > SCROLL_MAX) return resolve();
        still = scrollY === last ? still + 1 : 0;
        last = scrollY;
        if (still >= SCROLL_STILL) return resolve();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  /** Puts the mascot and the bubble by the block, without animation. */
  function layoutGuide(f: Focus) {
    const r = union(f.els);
    const m = px('--ask-guide-img');
    const gap = px('--ask-guide-gap');
    const maxW = px('--ask-guide-bubble-w');
    let mx: number;
    let my: number;
    if (sideRoom(r.left)) {
      // In the left margin, at mid-height; the bubble above it, in the same margin.
      mx = r.left - gap - m;
      my = r.top + r.height / 2 - m / 2;
      const w = Math.min(maxW, r.left - gap - GAP);
      guideText.style.width = `${w}px`;
      guideText.style.left = `${r.left - gap - w}px`;
      guideText.style.top = `${Math.max(GAP, my - gap / 2 - guideText.offsetHeight)}px`;
    } else {
      // Mobile, or no margin: just under the block, the bubble beside the mascot.
      mx = Math.max(GAP, r.left);
      my = r.bottom + gap / 2;
      const w = Math.min(maxW, innerWidth - mx - m - gap / 2 - GAP);
      guideText.style.width = `${w}px`;
      guideText.style.left = `${mx + m + gap / 2}px`;
      guideText.style.top = `${my}px`;
    }
    guideMascot.style.left = `${mx}px`;
    guideMascot.style.top = `${my}px`;
    return { mx, my, m };
  }

  const onRelease = (e: Event) => {
    if (scrolling || !focus) return;
    if (e instanceof KeyboardEvent && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    endFocus(false, e);
  };
  const RELEASE = ['scroll', 'wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  const arm = (on: boolean) =>
    RELEASE.forEach((t) =>
      on
        ? addEventListener(t, onRelease, { capture: true, passive: true })
        : removeEventListener(t, onRelease, { capture: true }),
    );

  // The reading focus (reveal.ts) pauses while Ask shows a block.
  const setPaused = (on: boolean) => document.dispatchEvent(new CustomEvent('ask:focus', { detail: on }));

  const clearMarks = () => {
    for (const attr of ['data-ask-dim', 'data-ask-target', 'data-ask-fx'])
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
    html.removeAttribute('data-ask-leaving');
  };

  const resetGuide = () => {
    clearTimeout(backTimer);
    guide.hidden = true;
    guideMascot.removeAttribute('data-fly');
    guideMascot.style.transform = '';
    guideJump.removeAttribute('data-anim');
    guideText.removeAttribute('data-in');
    openImg.style.visibility = '';
    img.style.visibility = '';
  };

  async function startFocus(anchor: string, text: string, reopen: boolean) {
    if (focus) endFocus(true);
    const els = anchorEls(anchor);
    if (!els.length) return;
    // Reduced motion: no scroll animation, no blur, the mascot stays home (and the panel stays open).
    const still = reduce.matches;
    const f: Focus = { els, reopen: !still && reopen, shown: false };
    focus = f;
    clearTimeout(leaveTimer);
    resetGuide();
    clearMarks();
    html.setAttribute('data-ask-focus', '');
    setPaused(true);

    // Where the mascot takes off from: the open panel's mascot, or the peeking head.
    const from = (isOpen() ? openImg : img).getBoundingClientRect();
    if (!still && isOpen()) fold(false);

    // Scroll so the block (and, without a side margin, the mascot under it) sits mid-screen.
    const r = union(els);
    const below = !still && !sideRoom(r.left) ? px('--ask-guide-img') + px('--ask-guide-gap') : 0;
    const h = r.height + below;
    let top = scrollY + r.top + h / 2 - innerHeight / 2;
    if (h > innerHeight - 2 * TALL_MARGIN) top = scrollY + r.top - TALL_MARGIN;
    top = Math.round(Math.max(0, Math.min(html.scrollHeight - innerHeight, top)));
    scrolling = true;
    arm(true);
    if (Math.abs(top - scrollY) >= 1) {
      scrollTo({ top, behavior: still ? 'auto' : 'smooth' });
      await scrollDone(top);
    }
    // Let the scroll's last events pass before any of them can count as the visitor's.
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    if (focus !== f) return;
    scrolling = false;

    // The rest of the page blurs and fades; the block stays sharp.
    const dims = dimSet(els);
    for (const e of [...dims, ...els]) e.setAttribute('data-ask-fx', '');
    void html.offsetWidth;
    for (const e of els) e.setAttribute('data-ask-target', '');
    for (const e of dims) e.setAttribute('data-ask-dim', '');
    f.shown = true;
    if (still) return;

    // The mascot travels to the block (FLIP from where it was), lands with a small jump, then the answer shows.
    root.setAttribute('data-away', '');
    guideText.textContent = text;
    guide.hidden = false;
    const to = layoutGuide(f);
    guideMascot.style.transform = `translate(${from.left - to.mx}px, ${from.top - to.my}px) scale(${from.width / to.m})`;
    void guideMascot.offsetWidth;
    guideMascot.setAttribute('data-fly', 'in');
    guideMascot.style.transform = 'none';
    guideMascot.addEventListener(
      'transitionend',
      () => {
        if (focus !== f) return;
        void guideJump.offsetWidth;
        guideJump.setAttribute('data-anim', '');
        guideText.setAttribute('data-in', '');
        if (text) guideText.focus({ preventScroll: true });
      },
      { once: true },
    );
  }

  /** Back to normal in 200ms: the mascot returns to its place and the panel reopens with the conversation. */
  function endFocus(instant = false, cause?: Event) {
    const f = focus;
    if (!f) return;
    focus = null;
    scrolling = false;
    arm(false);
    setPaused(false);
    html.removeAttribute('data-ask-focus');
    guideText.removeAttribute('data-in');

    clearTimeout(leaveTimer);
    clearTimeout(gestureTimer);
    if (instant) {
      clearMarks();
      root.removeAttribute('data-away');
      return resetGuide();
    }
    html.setAttribute('data-ask-leaving', '');
    document.querySelectorAll('[data-ask-dim]').forEach((e) => e.removeAttribute('data-ask-dim'));
    document.querySelectorAll('[data-ask-target]').forEach((e) => e.removeAttribute('data-ask-target'));
    leaveTimer = window.setTimeout(clearMarks, px('--t-ask-focus-out'));

    // The panel comes back once the gesture is over: a popover opened during a click would be light-dismissed
    // by that same click (and by the same Escape key).
    const back = () => {
      if (focus) return;
      root.removeAttribute('data-away');
      if (f.reopen) fold(true);
      if (guide.hidden) return;
      // Fly back to the reopened panel's mascot, or to the peeking head.
      const dest = isOpen() ? openImg : img;
      const r = dest.getBoundingClientRect();
      // The head's slot is still growing back: aim where it ends, not where it is.
      const peek = px(innerWidth < MOBILE ? '--ask-peek-m' : '--ask-peek');
      const to = dest === img ? { left: r.left, top: innerHeight - peek, width: r.width } : r;
      dest.style.visibility = 'hidden';
      const mx = parseFloat(guideMascot.style.left);
      const my = parseFloat(guideMascot.style.top);
      guideMascot.setAttribute('data-fly', 'back');
      guideMascot.style.transform = `translate(${to.left - mx}px, ${to.top - my}px) scale(${to.width / guideMascot.offsetWidth})`;
      guideMascot.addEventListener('transitionend', resetGuide, { once: true });
      backTimer = window.setTimeout(resetGuide, px('--t-ask-return') + 100);
    };
    const until = { pointerdown: 'pointerup', touchstart: 'touchend', keydown: 'keyup' }[cause?.type ?? ''] as
      | string
      | undefined;
    if (!until) return back();
    let ran = false;
    const go = () => {
      if (ran) return;
      ran = true;
      removeEventListener(until, go, true);
      clearTimeout(gestureTimer);
      window.setTimeout(back, 0);
    };
    addEventListener(until, go, true);
    gestureTimer = window.setTimeout(go, GESTURE_MAX);
  }

  // Arrival from "Show me →" (or a shared ?ask= link): show the block once the page has settled.
  document.addEventListener('astro:page-load', () => {
    place();
    const params = new URLSearchParams(location.search);
    const id = params.get('ask');
    const from = arrival;
    arrival = null;
    if (!id) return;
    params.delete('ask');
    const qs = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
    const text = from?.anchor === id ? from.text : '';
    Promise.resolve(document.fonts?.ready).then(() =>
      window.setTimeout(() => startFocus(id, text, from?.anchor === id), ARRIVE_DELAY),
    );
  });

  document.addEventListener('astro:before-swap', () => {
    endFocus(true);
    if (isOpen()) {
      if (arrival) fold(false);
      else pop.hidePopover();
    }
  });
}
