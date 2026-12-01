import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Blog posts live at the site root (/<slug>/) like they did on WordPress
const posts = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    // Search result snippet, about 155 characters; falls back to the excerpt
    description: z.string().optional(),
    date: z.coerce.date(),
    categories: z.array(z.enum(['case-studies', 'highlights', 'stories', 'shopping-app'])).min(1),
    image: z.string().optional(),
    imageAlt: z.string().default(''),
    excerpt: z.string().optional(),
    // Imported posts reuse their exact WordPress markup from src/wp/posts/<wpKey>/
    wpKey: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts };
