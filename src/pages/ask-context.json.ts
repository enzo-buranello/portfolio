// What Ask may talk about, generated at build: one entry per showable block, with the anchor id and page
// it lives on (same ids as data-ask-anchor in the markup). The Worker reads it into its system prompt.
// Placeholder copy is left out, so the agent never cites it.

import type { APIRoute } from 'astro';
import { getCollection, render } from 'astro:content';
import { about, site, tools, work } from '../data/site';
import { getProjects } from '../lib/work';

type Block = { id: string; page: string; title: string; text: string };

const isPlaceholder = (text: string) => !text.trim() || /^placeholder\b/i.test(text.trim());
const clean = (md: string) =>
  md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** "## Heading" sections of a markdown body, with Astro's heading ids (the case-study anchors use them). */
const sections = (body: string, ids: string[]) =>
  body
    .split(/^## /m)
    .slice(1)
    .map((part, i) => {
      const [heading, ...rest] = part.split('\n');
      return { heading: heading.trim(), id: ids[i], text: clean(rest.join('\n')) };
    });

export const GET: APIRoute = async () => {
  const projects = await getProjects();
  const names = Object.fromEntries(projects.map((p) => [p.id, p.data.title]));
  const blocks: Block[] = [
    { id: 'about-promise', page: 'about', title: 'About: promise', text: about.promise },
    { id: 'about-hook', page: 'about', title: 'About: what he focuses on', text: about.hook },
    { id: 'about-path', page: 'about', title: 'About: background', text: about.path },
    {
      id: 'about-built',
      page: 'about',
      title: "About: projects he's built",
      text: `${about.built.lead} ${about.built.links.map((l) => `${l.text} (${names[l.project] ?? l.project})`).join(', ')}. Tools: ${tools.map((t) => t.name).join(', ')}.`,
    },
    { id: 'about-location', page: 'about', title: 'About: location', text: about.location },
    { id: 'work-intro', page: 'work', title: 'Work: intro', text: work.intro },
  ];

  for (const p of projects) {
    const { title, platform, year, role, summary } = p.data;
    const facts = `${title}: ${summary} ${platform}, ${year}. Role: ${role}.`;
    blocks.push({ id: `work-${p.id}`, page: 'work', title: `Work card: ${title}`, text: facts });
    blocks.push({ id: `${p.id}-intro`, page: `work/${p.id}`, title: `Case study: ${title}`, text: facts });
    const ids = (await render(p)).headings.filter((h) => h.depth === 2).map((h) => h.slug);
    for (const s of sections(p.body ?? '', ids)) {
      if (!s.id || s.id === 'links' || isPlaceholder(s.text)) continue;
      // Section anchor: <project>-<heading id>, resolved in the page through data-ask-sections.
      blocks.push({ id: `${p.id}-${s.id}`, page: `work/${p.id}`, title: `${title}: ${s.heading}`, text: s.text });
    }
  }

  for (const entry of await getCollection('lab')) {
    const body = clean(entry.body ?? '');
    const text = `${entry.data.title}. Principle: ${entry.data.principle}.${isPlaceholder(body) ? '' : ` ${body}`}`;
    blocks.push({ id: `lab-${entry.id}`, page: 'lab', title: `Lab: ${entry.data.title}`, text });
  }

  const body = {
    person: { name: site.name, role: site.role },
    pages: { work: '/', about: '/about/', lab: '/lab/', 'work/<id>': '/work/<id>/' },
    blocks,
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { 'Content-Type': 'application/json' } });
};
