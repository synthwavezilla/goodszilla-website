import { existsSync } from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { pages } from './wp';
import { publishedPosts, type Post } from './posts';

export const SITE = 'https://goodszilla.ca';
export const SITE_NAME = 'Goodszilla';
export const LOGO = '/wp-content/uploads/2023/09/Horizontal-Blue.png';
// Shared image for pages without one of their own (the home page hero)
export const DEFAULT_IMAGE = '/wp-content/uploads/2024/05/Goodszilla_Charity_2.png';
const SOCIAL = [
  'https://www.facebook.com/Goodszillapp',
  'https://www.instagram.com/goodszillapp/',
  'https://www.linkedin.com/company/goodszillapp/',
  'https://x.com/goodszillapp',
];

export type Seo = { description?: string; image?: string; type?: 'website' | 'article'; published?: Date; jsonLd?: object[] };

// WordPress had no meta descriptions, these were written for the new site (listed in CONTENT-CHANGES.md)
const PAGE_DESCRIPTIONS: Record<string, string> = {
  '/': 'Goodszilla gives brands charitable giving tools for online and in-store checkout, connecting conscious shoppers to the causes they care about.',
  '/our-mission/': 'Goodszilla builds digital tools that help brands drive social impact through conscious shopping, so every sale can make a change.',
  '/online-giving/': "Conscious Cart adds customizable giving campaigns to your online store's checkout to boost brand loyalty, customer engagement and cart conversion.",
  '/in-store-giving/': "Let customers round up or donate to a charity of their choice at the till with Goodszilla's In-Store Giving, built on trusted point-of-sale technology.",
  '/pricing/': "Plans and pricing for Goodszilla's Conscious Cart online giving and In-Store Giving. Add customizable giveback campaigns to your checkout.",
  '/for-charities-2/': 'Goodszilla helps charities reach new donors through brand partnerships, purchases with purpose and custom fundraising campaigns.',
  '/case-studies/': 'How brands grew cart conversion, average order value and customer engagement by adding charitable giving to checkout with Goodszilla.',
  '/faq/': 'Answers to common questions about Goodszilla: how donations are processed, which charities you can support, and how to get started.',
  '/contact/': 'Contact Goodszilla to add charitable giving to your online store or point of sale, or sign up for our newsletter.',
  '/blog/': 'Stories, highlights and news from Goodszilla on charitable giving, conscious shopping and brands making a social impact.',
  '/terms-of-use/': "The terms of use for Goodszilla's websites, apps, tools and services.",
  '/privacy-policy/': 'How Goodszilla collects, uses and protects personal information.',
  '/conscious-cart/': "Turn every transaction into impact. Get Goodszilla's guide to how charitable giving at checkout drives brand growth.",
};

const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  'case-studies': 'Goodszilla case studies: how brands grew conversion, order value and loyalty by adding charitable giving to checkout.',
  highlights: 'Highlights from brands and charities making a social impact with Goodszilla.',
  stories: 'Stories from Goodszilla about charitable giving, conscious shopping and the brands and charities we work with.',
  'shopping-app': 'How charities raise funds with Goodszilla shopping app partnerships and charitable online marketplaces.',
};

// Pages use WebP copies, but some link preview crawlers only take JPG/PNG, so share the original
export function shareImage(src: string) {
  if (!src.endsWith('.webp')) return src;
  const base = src.slice(0, -5);
  return ['.jpg', '.jpeg', '.png'].map((ext) => base + ext).find((p) => existsSync(path.join(process.cwd(), 'public', p))) ?? src;
}

export function pageDescription(route: string) {
  const cat = route.match(/^\/category\/([^/]+)\/(?:page\/(\d+)\/)?$/);
  if (!cat) return PAGE_DESCRIPTIONS[route];
  const text = CATEGORY_DESCRIPTIONS[cat[1]];
  return text && cat[2] ? `${text} Page ${cat[2]}.` : text;
}

function plainText(html: string) {
  return cheerio.load(html, null, false).root().text().replace(/\s+/g, ' ').trim();
}

// Search engines show about 155 characters
function clip(text: string, max = 155) {
  const t = text.replace(/\s*\[…\]$/, '').trim();
  return t.length <= max ? t : t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}

export function postDescription(p: Post) {
  return p.data.description ?? clip(p.data.excerpt ? plainText(p.data.excerpt) : plainText(p.rendered?.html ?? ''));
}

const organization = { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/`, logo: SITE + LOGO, sameAs: SOCIAL };

export function homeJsonLd() {
  return [
    { '@context': 'https://schema.org', ...organization },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: `${SITE}/` },
  ];
}

export function postSeo(p: Post): Seo {
  const url = `${SITE}/${p.id}/`;
  const description = postDescription(p);
  const image = p.data.image ? SITE + shareImage(p.data.image) : undefined;
  return {
    description,
    image: p.data.image,
    type: 'article',
    published: p.data.date,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: p.data.title,
        description,
        datePublished: p.data.date.toISOString(),
        url,
        mainEntityOfPage: url,
        ...(image && { image }),
        author: organization,
        publisher: organization,
      },
    ],
  };
}

// Link text Lighthouse and search engines treat as meaningless on its own
const GENERIC_TEXT = new Set(['learn more', 'read more', 'more', 'click here', 'here', 'see more', 'more info', 'continue reading', 'start', 'go']);

const SOCIAL_NAMES: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', twitter: 'X (Twitter)', x: 'X (Twitter)' };
const socialName = (href: string) => {
  const name = href.match(/^https?:\/\/(?:www\.)?(facebook|instagram|linkedin|twitter|x)\.com\//)?.[1];
  return name && `Goodszilla on ${SOCIAL_NAMES[name]}`;
};

let titles: Map<string, string> | undefined;
async function linkTitles() {
  if (!titles) {
    titles = new Map(pages().map((p) => [p.meta.route, p.meta.title.replace(/\s*\|\s*Goodszilla$/, '')]));
    titles.set('/', 'Goodszilla home');
    // The Privacy Policy's "here" link, redirected in _redirects
    titles.set('/partner.html', 'charity partner sign-up');
    for (const p of await publishedPosts()) titles.set(`/${p.id}/`, p.data.title);
  }
  return titles;
}

// Gives "Learn More"-style and image-only links a name saying where they go, without changing how they look
export async function labelLinks(html: string) {
  const known = await linkTitles();
  const $ = cheerio.load(html, null, false);
  $('a[href]').each((_, el) => {
    const a = $(el);
    const href = (a.attr('href') ?? '').replace(/^https?:\/\/(www\.)?goodszilla\.ca/, '');
    const label = known.get(href.split('#')[0]) ?? socialName(href);
    if (!label || a.attr('aria-label')) return;
    // Divi icon fonts put a glyph character in <i class="et-pb-icon">, which isn't real text
    const text = a.clone().find('.et-pb-icon').remove().end().text().replace(/\s+/g, ' ').trim().toLowerCase();
    if (GENERIC_TEXT.has(text)) {
      a.append(`<span class="screen-reader-text"> about ${$('<i>').text(label).html()}</span>`);
    } else if (
      !a.attr('title') &&
      // Divi's classic social icons hide their text with CSS, so they count as empty too
      (socialName(href) || (!text && !a.find('img[alt]').filter((_, i) => !!$(i).attr('alt')?.trim()).length))
    ) {
      a.attr('aria-label', label);
    }
  });
  return $.html();
}
