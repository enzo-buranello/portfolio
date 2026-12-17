import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const work = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/work' }),
  schema: z.object({
    title: z.string(),
    platform: z.string(),
    year: z.number(),
    role: z.string(),
    icon: z.string().optional(),
    cover: z.string().optional(),
    summary: z.string(),
    order: z.number(),
    hoverLabel: z.string(),
    featured: z.boolean().optional(),
  }),
});

const lab = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/lab' }),
  schema: z.object({
    title: z.string(),
    principle: z.string(),
    date: z.coerce.date(),
    media: z.string().optional(),
  }),
});

export const collections = { work, lab };
