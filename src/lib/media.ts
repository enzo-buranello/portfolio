import type { ImageMetadata } from 'astro';

const images = import.meta.glob<{ default: ImageMetadata }>('/src/assets/media/*.{jpg,jpeg,png,webp,avif,gif}', {
  eager: true,
});
const videos = import.meta.glob<string>('/src/assets/media/*.{mp4,webm}', {
  eager: true,
  query: '?url',
  import: 'default',
});

export type Media =
  | { kind: 'image'; image: ImageMetadata }
  | { kind: 'gif'; src: string; width: number; height: number }
  | { kind: 'video'; src: string };

export function resolveMedia(name?: string): Media | null {
  if (!name) return null;
  const key = `/src/assets/media/${name}`;
  if (videos[key]) return { kind: 'video', src: videos[key] };
  const image = images[key]?.default;
  if (!image) throw new Error(`Media not found: ${key}`);
  if (image.format === 'gif') return { kind: 'gif', src: image.src, width: image.width, height: image.height };
  return { kind: 'image', image };
}
