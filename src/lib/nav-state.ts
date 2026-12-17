export type NavState = {
  top: '/' | '/about/' | '/lab/' | null;
  project: string | null;
  back: { href: string; label: string } | null;
};

export function navState(pathname: string): NavState {
  const path = pathname.endsWith('/') ? pathname : `${pathname}/`;
  const project = path.match(/^\/work\/([^/]+)\/$/)?.[1] ?? null;
  const top = project || path === '/' ? '/' : path === '/about/' || path === '/lab/' ? path : null;
  return { top, project, back: project ? { href: '/', label: 'Work' } : null };
}
