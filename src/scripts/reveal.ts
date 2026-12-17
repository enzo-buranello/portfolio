// Two layers per block:
// 1. Arrival (once): text rises line by line in masks; visuals fade up. Written on the words / children.
// 2. Reading focus (scroll-linked, reversible): opacity from distance to the viewport centre. Written on the block.
// 3. Reading halo (About): one very light band slides behind the sharpest paragraph. Placed with a transform
//    from cached offsets, so it never reads layout while scrolling.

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
// Halo: page holding it, blocks it never sits behind, how sharp its paragraph must be, room around the text.
const HALO_SCOPE = 'article.about';
const HALO_SKIP = 'header, [data-map-block], .contact, [data-no-halo]';
const HALO_SHARP = 0.8;
const HALO_PAD = 20;

type Block = {
  el: HTMLElement;
  text: boolean;
  words: HTMLElement[];
  revealed: boolean;
  o: number;
  layer: boolean;
  // Halo candidate, with its place in the halo's container (cached; re-read on resize and once fonts load).
  halo: boolean;
  inHeader: boolean;
  top: number;
  height: number;
};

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
    halo: false,
    inHeader: !!el.closest('header'),
    top: 0,
    height: 0,
  }));
  if (!blocks.length) return () => {};

  // One halo per page, behind the text of the About article only.
  const scope = document.querySelector<HTMLElement>(HALO_SCOPE);
  const candidates = scope ? blocks.filter((b) => b.text && scope.contains(b.el) && !b.el.closest(HALO_SKIP)) : [];
  candidates.forEach((b) => (b.halo = true));
  let halo: HTMLElement | null = null;
  let haloY = NaN;
  let haloH = -1;
  let haloOn = false;
  let instantFrame = 0;
  if (scope && candidates.length) {
    halo = document.createElement('div');
    halo.className = 'focus-halo';
    halo.setAttribute('aria-hidden', 'true');
    scope.classList.add('has-halo');
    scope.prepend(halo);
  }
  // Offsets ignore transforms (arrivals, map resize), so the cache stays true while things move.
  const measureHalo = () => {
    if (!scope) return;
    for (const b of candidates) {
      // The scope is positioned (.has-halo), so every offsetParent chain ends on it.
      let top = 0;
      for (let n: HTMLElement | null = b.el; n && n !== scope; n = n.offsetParent as HTMLElement | null) {
        top += n.offsetTop;
      }
      b.top = top;
      b.height = b.el.offsetHeight;
    }
    haloY = NaN;
  };

  let alive = true;
  let ready = false;
  let frame = 0;
  let resizeTimer = 0;
  let observer: IntersectionObserver | null = null;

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
    if (halo) placeHalo(rects, line);
  };

  // The sharpest candidate (ties: nearest the focus line). Hidden while the header is as sharp (first screen)
  // or when no paragraph is sharp or being read (around the map). Written only on change.
  const placeHalo = (rects: DOMRect[], line: number) => {
    let best: Block | null = null;
    let bestGap = Infinity;
    let header = 0;
    const vh = innerHeight;
    blocks.forEach((block, i) => {
      const r = rects[i];
      if (r.bottom < 0 || r.top > vh) return;
      if (!block.halo) {
        if (block.inHeader) header = Math.max(header, block.o);
        return;
      }
      if (!block.revealed) return;
      const gap = Math.abs(r.top + r.height / 2 - line);
      if (!best || block.o > best.o || (block.o === best.o && gap < bestGap)) {
        best = block;
        bestGap = gap;
      }
    });
    const target = best as Block | null;
    // Sharp enough, or being read (tall paragraphs on phones never get fully sharp).
    const r = target ? rects[blocks.indexOf(target)] : null;
    const reading = !!r && line >= r.top && line <= r.bottom;
    const on = !!target && target.o > header && (target.o >= HALO_SHARP || reading);
    if (on && target) {
      const y = target.top - HALO_PAD;
      const h = target.height + 2 * HALO_PAD;
      // First appearance, and after a resize: placed where it is, never slid there.
      if (Number.isNaN(haloY)) {
        halo!.setAttribute('data-instant', '');
        cancelAnimationFrame(instantFrame);
        instantFrame = requestAnimationFrame(() =>
          requestAnimationFrame(() => halo?.removeAttribute('data-instant')),
        );
      }
      if (y !== haloY) {
        haloY = y;
        halo!.style.transform = `translateY(${y}px)`;
      }
      if (h !== haloH) {
        haloH = h;
        halo!.style.height = `${h}px`;
      }
    }
    if (on !== haloOn) {
      haloOn = on;
      halo!.style.opacity = on ? '1' : '0';
    }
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
      measureHalo();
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
    measureHalo();
    ready = true;
    request();

    addEventListener('scroll', request, { passive: true });
    addEventListener('resize', onResize, { passive: true });
    addEventListener('resize', request, { passive: true });
  });

  return () => {
    alive = false;
    observer?.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(instantFrame);
    halo?.remove();
    scope?.classList.remove('has-halo');
    clearTimeout(resizeTimer);
    removeEventListener('scroll', request);
    removeEventListener('resize', onResize);
    removeEventListener('resize', request);
  };
}
