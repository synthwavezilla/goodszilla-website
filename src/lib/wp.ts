import * as cheerio from 'cheerio';

// Markup snapshotted from the WordPress/Divi site by scripts/import-wp.ts
const files = import.meta.glob<string>('/src/wp/**/*.{html,json}', { query: '?raw', import: 'default', eager: true });

export type WpMeta = { route: string; title: string; bodyAttrs: Record<string, string>; prefix: string; classic?: boolean };
export type WpParts = { key: string; meta: WpMeta; head: string; main: string; tail: string };

function file(rel: string) {
  const v = files[`/src/wp/${rel}`];
  if (v === undefined) throw new Error(`Missing src/wp/${rel}`);
  return v;
}

export function hasFile(rel: string) {
  return files[`/src/wp/${rel}`] !== undefined;
}

export const header = file('header.html');
export const footer = file('footer.html');

export function pages(): WpParts[] {
  return Object.keys(files)
    .map((k) => k.match(/^\/src\/wp\/pages\/([^/]+)\/meta\.json$/)?.[1])
    .filter((k): k is string => !!k)
    .map((k) => ({
      key: k,
      meta: JSON.parse(file(`pages/${k}/meta.json`)) as WpMeta,
      head: file(`pages/${k}/head.html`),
      main: file(`pages/${k}/main.html`),
      tail: file(`pages/${k}/tail.html`),
    }));
}

export function postParts(key: string) {
  return {
    meta: JSON.parse(file(`posts/${key}/meta.json`)) as WpMeta,
    head: file(`posts/${key}/head.html`),
    tail: file(`posts/${key}/tail.html`),
    reference: file(`posts/${key}/main.reference.html`),
  };
}

export function referenceKeys() {
  return Object.keys(files)
    .map((k) => k.match(/^\/src\/wp\/posts\/([^/]+)\/main\.reference\.html$/)?.[1])
    .filter((k): k is string => !!k);
}

export function pageId(meta: WpMeta) {
  return meta.bodyAttrs.class?.match(/\bpage-id-(\d+)\b/)?.[1];
}

// WordPress puts state classes in a fixed spot in the class list, keep the same order
function addClasses(el: cheerio.Cheerio<any>, add: string, before: RegExp) {
  const list = (el.attr('class') ?? '').split(/\s+/).filter(Boolean);
  const i = list.findIndex((c) => before.test(c));
  list.splice(i < 0 ? list.length : i, 0, ...add.split(' ').filter((c) => !list.includes(c)));
  el.attr('class', list.join(' '));
}

// Re-applies the "current page" menu state WordPress rendered per page
export function markActive(html: string, route: string, id: string | undefined) {
  if (!id) return html;
  const $ = cheerio.load(html, null, false);
  $('li.menu-item').each((_, li) => {
    const a = $(li).children('a').first();
    const href = a.attr('href') ?? '';
    // Custom links match without their #anchor and only get current-menu-item
    const custom = $(li).hasClass('menu-item-type-custom');
    if ((custom ? href.split('#')[0] : href) !== route) return;
    addClasses($(li), custom ? 'current-menu-item' : `current-menu-item page_item page-item-${id} current_page_item`, /^menu-item-\d+$/);
    a.attr('aria-current', 'page');
    $(li).parents('li.menu-item').each((n, p) => {
      addClasses($(p), n === 0 ? 'current-menu-ancestor current-menu-parent' : 'current-menu-ancestor', /^menu-item-has-children$/);
    });
  });
  return $.html();
}

// Same wrappers Divi renders around the Theme Builder header, body and footer
export function assembleBody(prefix: string, main: string, tail: string, route: string, id: string | undefined) {
  return (
    prefix +
    '<div id="page-container">\n<div id="et-boc" class="et-boc">\n\t\t\t\n\t\t' +
    markActive(header, route, id) +
    '\n\t<div id="et-main-area">' +
    main +
    markActive(footer, route, id) +
    '\n\t\t</div>\n\n\t\t\t\n\t\t</div>\n\t\t</div>' +
    tail
  );
}
