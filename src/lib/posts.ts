import * as cheerio from 'cheerio';
import { getCollection, type CollectionEntry } from 'astro:content';
import { hasFile, postParts, referenceKeys } from './wp';
import { CATEGORY_NAMES, dateLabel, inCategory, rebuildList } from './lists';

export type Post = CollectionEntry<'posts'>;

// New posts borrow the Divi template of an imported post of the same kind
const TEMPLATE_KEY = { caseStudy: 'sf-dance-gear', story: 'make-a-wish-consistent-marketing' };

// Related cards: blog module on case study posts, Blog Extras on stories
const RELATED_LISTS = ['.et_pb_blog_0_tb_body .et_pb_ajax_pagination_container', '.et_pb_blog_extras_0_tb_body .el-dbe-blog-extra'];

const isCaseStudy = inCategory('case-studies');

export async function publishedPosts() {
  const all = await getCollection('posts', (p) => !p.data.draft);
  return all.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
}

// WordPress showed the 3 newest case studies (minus the current post) under every post
function relatedPosts(post: Post, all: Post[]) {
  return all.filter((p) => isCaseStudy(p) && p.id !== post.id).slice(0, 3);
}

// Related cards WordPress rendered, per list type, so unchanged cards stay byte-identical
let knownCards: Map<string, Map<string, string>> | undefined;
function cardsFor(selector: string) {
  if (!knownCards) {
    knownCards = new Map(RELATED_LISTS.map((s) => [s, new Map()]));
    for (const key of referenceKeys()) {
      const $ = cheerio.load(postParts(key).reference, null, false);
      for (const s of RELATED_LISTS) {
        $(s).children('article').each((_, el) => {
          const href = $(el).find('.entry-title a').attr('href');
          if (href) knownCards!.get(s)!.set(href, $.html(el));
        });
      }
    }
  }
  return knownCards.get(selector)!;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const categoryLinks = (p: Post) => p.data.categories.map((c) => `<a href="/category/${c}/">${CATEGORY_NAMES[c]}</a>`).join(' | ');

// Rebuilds a Divi post page from its WordPress markup with this post's data and the current related list
export function renderPost(post: Post, all: Post[]) {
  const own = post.data.wpKey && hasFile(`posts/${post.data.wpKey}/main.reference.html`) ? post.data.wpKey : undefined;
  const key = own ?? (isCaseStudy(post) ? TEMPLATE_KEY.caseStudy : TEMPLATE_KEY.story);
  const parts = postParts(key);
  const $ = cheerio.load(parts.reference, null, false);

  $('.et_pb_text_0_tb_body .et_pb_text_inner h1').text(post.data.title);

  const img = $('.et_pb_image_0_tb_body img').first();
  if (!post.data.image) {
    if (!own) $('.et_pb_image_0_tb_body').remove();
  } else if (img.attr('src') !== post.data.image) {
    img.attr('src', post.data.image).attr('alt', post.data.imageAlt).attr('title', post.data.title);
    img.removeAttr('srcset').removeAttr('sizes').removeAttr('width').removeAttr('height').removeAttr('class');
  }

  // Case study template: one blurb with categories; story template: date blurb, then categories
  const blurbs = $('.et_pb_blurb .et_pb_module_header span');
  if (blurbs.length === 2) {
    blurbs.eq(0).text(dateLabel(post.data.date));
    blurbs.eq(1).html(categoryLinks(post));
  } else {
    blurbs.eq(0).html(categoryLinks(post));
  }

  $('.et_pb_post_content_0_tb_body').html(post.rendered?.html ?? '');

  for (const s of RELATED_LISTS) {
    const list = $(s).first();
    if (list.length) rebuildList($, list, relatedPosts(post, all), cardsFor(s));
  }

  // WordPress paged these with ?et_blog, which a static site can't serve
  $('.pagination a').attr('href', '/category/case-studies/');

  return {
    main: $.html(),
    head: parts.head.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(post.data.title)} | Goodszilla</title>`),
    tail: parts.tail,
    meta: parts.meta,
  };
}
