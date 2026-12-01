import * as cheerio from 'cheerio';
import type { Post } from './posts';

export const CATEGORY_NAMES: Record<string, string> = {
  'case-studies': 'Case Studies',
  highlights: 'Highlights',
  stories: 'Stories',
  'shopping-app': 'Shopping App',
};

export const ARCHIVE_PAGE_SIZE = 6;

export const postUrl = (p: Post) => `/${p.id}/`;
export const inCategory = (cat: string) => (p: Post) => p.data.categories.includes(cat);
export const dateLabel = (d: Date, month: 'long' | 'short' = 'long') => d.toLocaleDateString('en-US', { month, day: 'numeric', year: 'numeric', timeZone: 'UTC' });

type ListRule = { container: string; filter: (p: Post) => boolean; limit?: number };

// Which posts each Divi blog module on a page showed on WordPress (limit = module's post count, none = all)
const PAGE_LISTS: Record<string, ListRule[]> = {
  home: [
    { container: '.et_pb_blog_extras_0 .swiper-wrapper', filter: inCategory('highlights'), limit: 3 },
    { container: '.et_pb_blog_extras_1 .el-dbe-blog-extra', filter: inCategory('stories'), limit: 3 },
  ],
  blog: [{ container: '.et_pb_blog_extras_0 .el-dbe-blog-extra', filter: (p) => !inCategory('case-studies')(p) }],
  'case-studies': [{ container: '.et_pb_blog_extras_0 .el-dbe-blog-extra', filter: inCategory('case-studies') }],
  'for-charities-2': [{ container: '.et_pb_blog_extras_0 .el-dbe-blog-extra', filter: inCategory('shopping-app'), limit: 3 }],
};

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function plainText(html: string) {
  return cheerio.load(html, null, false).root().text().replace(/\s+/g, ' ').trim();
}

// Cuts to about the same length as the sample card's excerpt so new cards line up with old ones
function excerptLike(sample: string, p: Post) {
  const text = plainText(p.rendered?.html ?? '') || p.data.excerpt || '';
  if (!sample.endsWith('...')) return text;
  const max = sample.length - 3;
  return text.length <= max ? text : text.slice(0, max).replace(/\s+\S*$/, '') + '...';
}

// Turns an existing card into one for another post (only used for posts added after the import)
function cloneCard($: cheerio.CheerioAPI, sample: cheerio.Cheerio<any>, p: Post) {
  const el = sample.clone();
  const oldHref = el.find('.entry-title a').attr('href') ?? '';
  el.find('a').filter((_, a) => $(a).attr('href') === oldHref).attr('href', postUrl(p));
  el.removeAttr('id');
  el.attr('class', (el.attr('class') ?? '').replace(/\s(post-\d+|category-[\w-]+|tag-[\w-]+)\b/g, '') + p.data.categories.map((c) => ` category-${c}`).join(''));
  const img = el.find('img').first();
  if (p.data.image) img.attr('src', p.data.image).attr('alt', p.data.imageAlt).removeAttr('srcset').removeAttr('sizes').removeAttr('width').removeAttr('height');
  else el.find('.entry-featured-image-url, .post-media').remove();
  el.find('.entry-title a').text(p.data.title);
  const excerpt = el.find('.post-data, .post-content-inner').first();
  if (excerpt.length) excerpt.html(`<p>${escapeHtml(excerptLike(excerpt.text().trim(), p))}</p>\n`);
  el.find('.post-categories').html(
    p.data.categories
      .map((c) => `<a href="/category/${c}/" target="_self" rel="category term tag" class="el_category_term el_term_${c}">${CATEGORY_NAMES[c]}</a>`)
      .join(''),
  );
  // Archive bylines use WordPress's short month ("Sep 22, 2023")
  el.find('.published').text(dateLabel(p.data.date, 'short'));
  // Archive cards show the whole post after the byline
  const meta = el.find('p.post-meta');
  if (meta.length) {
    const cats = p.data.categories.map((c) => `<a href="/category/${c}/" rel="category tag">${CATEGORY_NAMES[c]}</a>`).join(', ');
    meta.html(`<span class="published">${dateLabel(p.data.date, 'short')}</span> | ${cats}`);
    meta.nextAll().remove();
    meta.after(p.rendered?.html ?? '');
  }
  return $.html(el);
}

// Replaces the cards in a list with the given posts, keeping WordPress's own markup for posts it rendered
const squash = (s: string) => s.replace(/\s+/g, '');
// WordPress cards use resized copies (photo-1024x674.png) of the post image (photo.png)
const unsized = (src: string) => src.replace(/-\d+x\d+(\.\w+)$/, '$1');

// Brings a card WordPress rendered up to date with the post's Markdown; returns null when nothing changed
function syncCard(html: string, p: Post) {
  const $ = cheerio.load(html, null, false);
  let changed = false;
  const title = $('.entry-title a').first();
  if (title.text() !== p.data.title) {
    title.text(p.data.title);
    changed = true;
  }
  const img = $('img').first();
  if (p.data.image && img.length && unsized(img.attr('src') ?? '') !== unsized(p.data.image)) {
    img.attr('src', p.data.image).attr('alt', p.data.imageAlt).removeAttr('srcset').removeAttr('sizes');
    changed = true;
  }
  const body = plainText(p.rendered?.html ?? '');
  const excerpt = $('.post-data, .post-content-inner').first();
  if (excerpt.length) {
    const shown = excerpt.text().trim();
    if (!squash(body).startsWith(squash(shown.replace(/\.\.\.$/, '')))) {
      excerpt.html(`<p>${escapeHtml(excerptLike(shown, p))}</p>\n`);
      changed = true;
    }
  }
  // Archive cards repeat the whole post after the byline
  const meta = $('p.post-meta').first();
  if (meta.length) {
    const rest = meta.nextAll();
    if (squash(rest.text()) !== squash(body)) {
      rest.remove();
      meta.after(p.rendered?.html ?? '');
      changed = true;
    }
  }
  return changed ? $.html() : null;
}

// Replaces the cards in a list with the given posts, keeping WordPress's own markup for posts it rendered
export function rebuildList($: cheerio.CheerioAPI, container: cheerio.Cheerio<any>, posts: Post[], known: Map<string, string> = new Map()) {
  const cards = container.children('article');
  if (!cards.length) return;
  const hrefOf = (el: any) => $(el).find('.entry-title a').attr('href') ?? '';
  const current = new Map(cards.toArray().map((el) => [hrefOf(el), $.html(el)]));
  const html = posts.map((p) => {
    const old = current.get(postUrl(p)) ?? known.get(postUrl(p));
    return old ? (syncCard(old, p) ?? old) : cloneCard($, cards.first(), p);
  });
  if (html.join() === [...current.values()].join()) return;
  const extras = container.closest('.et_pb_blog_extras').length > 0;
  container.contents().filter((_, n) => n.type === 'comment').remove();
  cards.remove();
  container.prepend(html.join(extras ? ' <!-- et_pb_post_extra -->' : '\n'));
}

export function applyPageLists(key: string, main: string, all: Post[]) {
  const rules = PAGE_LISTS[key];
  if (!rules) return main;
  const $ = cheerio.load(main, null, false);
  for (const rule of rules) {
    const container = $(rule.container).first();
    if (!container.length) throw new Error(`List ${rule.container} not found on ${key}`);
    rebuildList($, container, all.filter(rule.filter).slice(0, rule.limit));
  }
  // Blog Extras "Load More" called WordPress over ajax, the full list is shown instead
  $('.ajax-pagination').remove();
  return $.html();
}

// Archive cards from every captured archive page, so a post moving to another page keeps its exact markup
export function archiveCards(mains: string[]) {
  const known = new Map<string, string>();
  for (const main of mains) {
    const $ = cheerio.load(main, null, false);
    $('#left-area > article').each((_, el) => {
      const href = $(el).find('.entry-title a').attr('href');
      if (href) known.set(href, $.html(el));
    });
  }
  return known;
}

export function renderArchive(main: string, slug: string, posts: Post[], page: number, pages: number, known: Map<string, string>) {
  const $ = cheerio.load(main, null, false);
  rebuildList($, $('#left-area').first(), posts, known);
  const base = `/category/${slug}/`;
  const left = $('.pagination .alignleft');
  const right = $('.pagination .alignright');
  left.html(page < pages ? `<a href="${base}page/${page + 1}/">« Older Entries</a>` : '');
  right.html(page > 1 ? `<a href="${page === 2 ? base : `${base}page/${page - 1}/`}">Next Entries »</a>` : '');
  return $.html();
}
