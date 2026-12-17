import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://enzo-buranello.github.io',
  base: '/portfolio',
  trailingSlash: 'always',
  prefetch: { prefetchAll: true },
  vite: { build: { chunkSizeWarningLimit: 1200 } },
});
