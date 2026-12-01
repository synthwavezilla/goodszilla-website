import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import postbuild from './src/integrations/postbuild';

// WordPress URLs all end with a slash, keep them identical for SEO
export default defineConfig({
  site: 'https://goodszilla.ca',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [sitemap(), postbuild()],
});
