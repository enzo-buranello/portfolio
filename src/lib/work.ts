import { getCollection, render, type CollectionEntry } from 'astro:content';
import { withBase } from './url';

export type Project = CollectionEntry<'work'>;

const NAV_SECTIONS = ['problem', 'key-decision', 'ai-behavior', 'result'];

export async function getProjects() {
  return (await getCollection('work')).sort((a, b) => a.data.order - b.data.order);
}

export async function getSections(project: Project) {
  const { headings } = await render(project);
  return headings.filter((h) => h.depth === 2 && NAV_SECTIONS.includes(h.slug));
}

export const projectUrl = (id: string) => withBase(`/work/${id}/`);
