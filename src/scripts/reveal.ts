// Two layers per block:
// 1. Arrival (once): text rises line by line in masks; visuals fade up. Written on the words / children.
// 2. Reading focus (scroll-linked, reversible): opacity from distance to the viewport centre. Written on the block.

const BLOCKS = '.reveal, .prose > *, [data-reveal-children] > *';
const SKIP = '.sr-only, [data-rv-skip], svg, img, video, picture';
const FIRST_DELAY = 150;
const FONT_TIMEOUT = 1000;
const RESIZE_DEBOUNCE = 150;
const TRIGGER = 0.85;
const FOCUS_MIN = 0.36;
const FOCUS_GAIN = 1.5;
const EDGE = 0.25;
// Blocks within this many viewports of the screen get their own compositor layer, so focus changes never repaint text.
const LAYER_MARGIN = 0.5;
// Fallback if transitionend never fires: generous, so it can never cut an arrival short.
const ARRIVAL_FALLBACK = 1500;
const FALLBACK_PER_LINE = 100;
// At load the focus line sits near the top (share of viewport height) and everything above it is sharp;
// it then glides to the centre over FOCUS_TRAVEL viewports of scroll.
const FOCUS_TOP = 0.3;
const FOCUS_TRAVEL = 0.6;

type Block = { el: HTMLElement; text: boolean; words: HTMLElement[]; revealed: boolean; o: number; layer: boolean };

const reduce = matchMedia('(prefers-reduced-motion: reduce)');

function wrapWords(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.nodeValue?.trim() && !node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  const words: HTMLElement[] = [];
  for (const node of nodes) {
    const frag = document.createDocumentFragment();
    for (const part of node.nodeValue!.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        frag.append(part);
        continue;
      }
      const mask = document.createElement('span');
      const word = document.createElement('span');
      mask.className = 'w';
      word.textContent = part;
      mask.append(word);
      frag.append(mask);
      words.push(word);
    }
    node.replaceWith(frag);
  }
  return words;
}

function indexLines(block: Block) {
  let line = -1;
  let last = -Infinity;
  for (const word of block.words) {
    const top = Math.round((word.parentElement as HTMLElement).getBoundingClientRect().top);
    if (top > last + 2) {
      line++;
      last = top;
    }
    word.style.setProperty('--line', String(line));
  }
}

export function initReveal() {
  if (reduce.matches) return () => {};

  const blocks: Block[] = [...document.querySelectorAll<HTMLElement>(`${BLOCKS}, [data-focus]`)].map((el) => ({
    el,
    text: el.dataset.reveal !== 'fade',
    words: [],
    // Focus-only blocks (name, title) skip the arrival.
    revealed: el.hasAttribute('data-focus'),
    o: -1,
    layer: false,
  }));
  if (!blocks.length) return () => {};

  let alive = true;
  let ready = false;
  let frame = 0;
  let resizeTimer = 0;
  let observer: IntersectionObserver | null = null;
  let paused = document.documentElement.hasAttribute('data-ask-focus');
  const onAsk = (e: Event) => {
    paused = (e as CustomEvent<boolean>).detail;
    if (paused) return;
    for (const b of blocks) b.o = -1;
    request();
  };
  document.addEventListener('ask:focus', onAsk);

  const focus = () => {
    frame = 0;
    const vh = innerHeight;
    const mid = vh / 2;
    const max = document.documentElement.scrollHeight - vh;
    const atBottom = max <= 0 || scrollY + vh >= document.documentElement.scrollHeight - 2;
    const toBottom = atBottom ? 1 : Math.min(1, Math.max(0, 1 - (max - scrollY) / (vh * EDGE)));
    const last = blocks[blocks.length - 1];
    const t = Math.min(1, scrollY / (vh * FOCUS_TRAVEL));
    const atStart = 1 - t * t * (3 - 2 * t);
    const line = vh * (0.5 - (0.5 - FOCUS_TOP) * atStart);
    // Read every rect first, then write, so the loop never forces a style/layout pass per block.
    const rects = blocks.map((b) => b.el.getBoundingClientRect());
    blocks.forEach((block, i) => {
      const r = rects[i];
      if (!block.revealed) {
        // Covers jumps past a block, and blocks still in the bottom 15% at the page end.
        if (!ready || (r.top >= vh * TRIGGER && !(atBottom && r.top < vh))) return;
        observer?.unobserve(block.el);
        reveal(block, 0);
      }
      // Ask's focus mode owns the page's opacity while it shows a block.
      if (paused) return;
      const centre = r.top + r.height / 2;
      const gap = centre < line ? (line - centre) * (1 - atStart) : centre - line;
      const d = gap / (0.5 * vh);
      let o = Math.max(FOCUS_MIN, 1 - FOCUS_GAIN * d);
      const target = scrollY + centre - mid;
      if (target > max || block === last) o += (1 - o) * toBottom;
      const near = r.bottom > -vh * LAYER_MARGIN && r.top < vh * (1 + LAYER_MARGIN);
      if (near !== block.layer) {
        block.layer = near;
        block.el.style.willChange = near ? 'opacity' : '';
      }
      // Quantised, and written only on change: blocks at rest cost nothing while scrolling.
      o = Math.round(o * 100) / 100;
      if (o === block.o) return;
      block.o = o;
      block.el.style.opacity = String(o);
    });
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(focus);
  };

  // Once the words have arrived, put plain text back: hundreds of masked inline-blocks
  // make every later layout and paint of the block heavier for nothing.
  const settle = (block: Block, delay: number) => {
    const last = block.words.at(-1);
    if (!last) return;
    let timer = 0;
    const done = () => {
      clearTimeout(timer);
      last.removeEventListener('transitionend', done);
      for (const word of block.words) word.parentElement?.replaceWith(word.textContent ?? '');
      block.words = [];
      block.el.normalize();
    };
    last.addEventListener('transitionend', done);
    const lines = Number(last.style.getPropertyValue('--line')) || 0;
    timer = window.setTimeout(done, delay + ARRIVAL_FALLBACK + lines * FALLBACK_PER_LINE);
  };

  const reveal = (block: Block, delay: number) => {
    block.revealed = true;
    block.el.style.setProperty('--rv-delay', `${delay}ms`);
    block.el.dataset.rv = 'in';
    settle(block, delay);
    request();
  };

  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      blocks.filter((b) => b.text && !b.revealed).forEach(indexLines);
      request();
    }, RESIZE_DEBOUNCE);
  };

  const fonts = Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, FONT_TIMEOUT))]);
  fonts.then(() => {
    if (!alive) return;
    for (const block of blocks) {
      if (block.revealed) continue;
      if (block.text) {
        block.words = wrapWords(block.el);
        indexLines(block);
      }
      block.el.dataset.rv = 'ready';
    }

    let first = true;
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const block = blocks.find((b) => b.el === entry.target)!;
          if (entry.isIntersecting || entry.boundingClientRect.top < innerHeight * TRIGGER) {
            observer!.unobserve(entry.target);
            reveal(block, first ? FIRST_DELAY : 0);
          }
        }
        first = false;
      },
      { rootMargin: `0px 0px -${Math.round((1 - TRIGGER) * 100)}% 0px` },
    );
    blocks.filter((b) => !b.revealed).forEach((b) => observer!.observe(b.el));
    ready = true;
    request();

    addEventListener('scroll', request, { passive: true });
    addEventListener('resize', onResize, { passive: true });
    addEventListener('resize', request, { passive: true });
  });

  return () => {
    alive = false;
    document.removeEventListener('ask:focus', onAsk);
    observer?.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(resizeTimer);
    removeEventListener('scroll', request);
    removeEventListener('resize', onResize);
    removeEventListener('resize', request);
  };
}
