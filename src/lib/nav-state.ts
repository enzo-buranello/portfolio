import { stripBase, withBase } from './url';

export type NavState = {
  top: '/' | '/about/' | '/lab/' | null;
  project: string | null;
  back: { href: string; label: string } | null;
};

export function navState(pathname: string): NavState {
  const bare = stripBase(pathname);
  const path = bare.endsWith('/') ? bare : `${bare}/`;
  const project = path.match(/^\/work\/([^/]+)\/$/)?.[1] ?? null;
  const top = project || path === '/' ? '/' : path === '/about/' || path === '/lab/' ? path : null;
  return { top, project, back: project ? { href: withBase('/'), label: 'Work' } : null };
}
