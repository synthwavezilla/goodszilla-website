import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { publishedPosts } from '../../lib/posts';
import { CATEGORY_NAMES, postUrl } from '../../lib/lists';

// Served at /feed/ (see public/_redirects), same channel details as the WordPress feed
export async function GET(context: APIContext) {
  const posts = await publishedPosts();
  return rss({
    title: 'Goodszilla',
    description: 'One Click Big Impact',
    site: context.site!,
    items: posts.map((p) => ({
      title: p.data.title,
      link: postUrl(p),
      pubDate: p.data.date,
      categories: p.data.categories.map((c) => CATEGORY_NAMES[c]),
      description: p.data.excerpt,
      content: p.rendered?.html,
    })),
    customData: '<language>en-US</language>',
  });
}
