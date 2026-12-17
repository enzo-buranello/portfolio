const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Prefixes a site path with the deploy base (e.g. /portfolio). */
export const withBase = (path: string) => (path.startsWith('/') ? `${BASE}${path}` : path);

/** Removes the deploy base from a pathname. */
export const stripBase = (pathname: string) =>
  BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) || '/' : pathname;
