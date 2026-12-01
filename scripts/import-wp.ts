// One-off importer: snapshots the live WordPress/Divi site into this Astro project.
// Re-run any time before cutover to pick up edits made in wp-admin: `npm run import:wp`
import { mkdir, writeFile, access, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import * as cheerio from 'cheerio';

const ORIGIN = 'https://goodszilla.ca';
const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const WP_DIR = path.join(ROOT, 'src', 'wp');
const POSTS_DIR = path.join(ROOT, 'src', 'content', 'posts');
// WordPress left two real posts on placeholder slugs; the new site uses proper ones and redirects the old (public/_redirects)
const POST_SLUGS: Record<string, string> = {
  'auto-draft': 'a-good-cause-automated-comprehensive-solution',
  'hello-world': '10-canadian-organizations-to-support-this-black-history-month',
};
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) goodszilla-website-import';

// Scripts that only work with a live WordPress backend (forms are replaced by our own handler)
const DROP_SCRIPT = [/recaptcha/i, /divi-contact-form-helper/i, /DiviContactFormHelperPublicData/, /comment-reply/i, /wp-emoji/i];
// Head tags that only make sense on WordPress
const DROP_HEAD = [
  'link[rel="pingback"]', 'link[rel="EditURI"]', 'link[rel="shortlink"]', 'link[rel="https://api.w.org/"]',
  'link[type="application/json"]', 'link[type="application/json+oembed"]', 'link[type="text/xml+oembed"]',
  'link[rel="canonical"]', 'meta[name="generator"]', 'link[title$="Comments Feed"]',
];
const INLINE_CSS_MIN = 2000;

type WpPost = { slug: string; link: string; date: string; title: { rendered: string }; excerpt: { rendered: string }; categories: number[] };
type WpCategory = { id: number; slug: string; name: string; count: number };

const assets = new Set<string>();
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'user-agent': UA } });
    if (res.ok || attempt >= 3 || res.status === 404) return res;
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
}

async function getJson<T>(url: string): Promise<T> {
  const res = await get(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return (await res.json()) as T;
}

// Absolute site URLs become root-relative so the copy works on any host (preview URLs included)
function localize(s: string): string {
  return s
    .replace(/https?:\\\/\\\/(?:www\.)?goodszilla\.ca\\\//g, '\\/')
    .replace(/(?:https?:)?\/\/(?:www\.)?goodszilla\.ca\//g, '/')
    .replace(/(["'(\s])(?:https?:)?\/\/(?:www\.)?goodszilla\.ca(["')\s])/g, '$1/$2');
}

// Records every /wp-content or /wp-includes file a page uses so it can be downloaded
function collectAssets(s: string) {
  const flat = s.replace(/\\\//g, '/');
  for (const m of flat.matchAll(/\/wp-(?:content|includes)\/[^"'\s)<>,?#\\&]+/g)) {
    const p = decodeURI(m[0]).replace(/&#0?38;|&amp;/g, '&');
    if (/\.(php|html?)$/i.test(p) || p.endsWith('/')) continue;
    assets.add(p);
  }
}

async function exists(file: string) {
  try { await access(file); return true; } catch { return false; }
}

// Turns a raw [et_pb_heading] shortcode into the heading it describes (level, colour, alignment, size)
function shortcodeHeading(shortcode: string) {
  const a = Object.fromEntries([...shortcode.matchAll(/(\w+)=[”"]([^”"″]*)[”"″]/g)].map((m) => [m[1], m[2]]));
  const level = /^h[1-6]$/.test(a.title_level ?? '') ? a.title_level : 'h2';
  const style = [
    a.title_text_color && `color:${a.title_text_color}`,
    a.title_text_align && `text-align:${a.title_text_align}`,
    a.title_font_size && `font-size:${a.title_font_size}`,
    a.title_line_height && `line-height:${a.title_line_height}`,
  ].filter(Boolean);
  return `<${level}${style.length ? ` style="${style.join(';')}"` : ''}>${a.title}</${level}>`;
}

// Content fixes approved for the new site (listed in CONTENT-CHANGES.md), re-applied on every import
const CONTENT_FIXES: [RegExp | string, string | ((match: string) => string)][] = [
  // Divi printed these heading shortcodes as raw text on the live site
  [/\[et_pb_heading title=[”"].+?[”"][^\]]*\]\[\/et_pb_heading\]/g, shortcodeHeading],
  // FAQ: we no longer work with CanadaHelps, and the 2.5% fee claim was wrong
  [
    'Our partners include PayPal Giving Fund, CanadaHelps, and Make My Donation. Charities receive 100% of funds donated to PayPal Giving Fund to support them; donations are made to PayPal Giving Fund, which grants the donated funds to the recommended charities. CanadaHelps and Make My Donation deduct a 2.5% donation processing fee.',
    'Our partners include PayPal Giving Fund and Make My Donation. Charities receive 100% of funds donated to PayPal Giving Fund to support them; donations are made to PayPal Giving Fund, which grants the donated funds to the recommended charities.',
  ],
  ['<p><a href="https://www.canadahelps.org/en" target="_blank" rel="noopener">Canada Helps</a></p>\n', ''],
  // Terms of Use and Privacy Policy: same partners as the FAQ
  ['must be registered with CanadaHelps or another accessible payment method', 'must be registered with PayPal Giving Fund, Make My Donation or another accessible payment method'],
  [
    'through CanadaHelps. CanadaHelps may deduct a fee in accordance with its policy.',
    'through its donation partners, PayPal Giving Fund and Make My Donation. A donation partner may deduct a fee in accordance with its policy.',
  ],
  [
    'we use&nbsp;<a href="https://www.canadahelps.org/en/">CanadaHelps</a>&nbsp;to process donations',
    'we use&nbsp;<a href="https://www.paypal.com/ca/webapps/mpp/givingfund/home">PayPal Giving Fund</a>&nbsp;and&nbsp;<a href="https://makemydonation.org/">Make My Donation</a>&nbsp;to process donations',
  ],
  // Casino link spam the WordPress hack injected into page content (hidden blocks plus two visible links)
  [/<div style="overflow:hidden;height:1px;">(?:<a href="[^"]*">[^<]*<\/a>)+<\/div>\n?/g, ''],
  [/<p><span aria-hidden="true" style="position:absolute;left:-9999px;[^"]*">[\s\S]*?<\/span><\/p>\n?/g, ''],
  ['<p><a href="https://csia.in/">navi mumbai international airport</a></p>\n', ''],
  ['<p><a href="https://spna.org.uk/">https://spna.org.uk/</a></p>', ''],
  // WordPress serves this footer stylesheet empty, so category page 2 had an unstyled footer; the deferred copy has the styles
  [/\/et-core-unified-cpt-987553428\.min\.css/g, '/et-core-unified-cpt-deferred-987553428.min.css'],
];
const fixesUsed = new Set<number>();

function applyContentFixes(s: string) {
  CONTENT_FIXES.forEach(([from, to], i) => {
    const next = typeof from === 'string' ? s.split(from).join(to as string) : s.replace(from, to as (m: string) => string);
    if (next !== s) fixesUsed.add(i);
    s = next;
  });
  return s;
}

async function writeOut(file: string, data: string | Uint8Array) {
  await mkdir(path.dirname(file), { recursive: true });
  const text = typeof data === 'string' && /\.(html|md)$/.test(file) && !file.startsWith(PUBLIC);
  await writeFile(file, text ? applyContentFixes(data) : data);
}

// Google Fonts are self-hosted so the site makes no request to Google before cookie consent
async function selfHostFonts(css: string): Promise<string> {
  const urls = [...css.matchAll(/url\((["']?)(https:\/\/fonts\.gstatic\.com\/[^"')]+)\1\)/g)].map((m) => m[2]);
  for (const url of new Set(urls)) {
    const local = '/fonts/gstatic' + new URL(url).pathname;
    const file = path.join(PUBLIC, local);
    if (!(await exists(file))) {
      const res = await get(url);
      if (res.ok) await writeOut(file, new Uint8Array(await res.arrayBuffer()));
    }
    css = css.split(url).join(local);
  }
  return css;
}

async function externalizeStyles($: cheerio.CheerioAPI, scope: cheerio.Cheerio<any>) {
  for (const el of scope.find('style').toArray()) {
    const css = $(el).html() ?? '';
    if (css.length < INLINE_CSS_MIN) continue;
    const fixed = await selfHostFonts(localize(css));
    collectAssets(fixed);
    const href = `/css/inline/${hash(fixed)}.css`;
    const file = path.join(PUBLIC, href);
    if (!(await exists(file))) await writeOut(file, fixed);
    // Keep the id: Divi's late-CSS loader script anchors on it
    const id = $(el).attr('id');
    $(el).replaceWith(`<link rel="stylesheet"${id ? ` id="${id}"` : ''} href="${href}" />`);
  }
}

function dropScripts($: cheerio.CheerioAPI, scope: cheerio.Cheerio<any>) {
  for (const el of scope.find('script').toArray()) {
    const src = $(el).attr('src') ?? '';
    const body = $(el).html() ?? '';
    if (DROP_SCRIPT.some((re) => re.test(src) || re.test(body))) $(el).remove();
  }
}

// classic = page uses Divi's old theme header/footer instead of the Theme Builder ones, so its body is kept whole
type Snapshot = { head: string; bodyAttrs: Record<string, string>; prefix: string; header: string; main: string; footer: string; tail: string; title: string; classic: boolean };

async function snapshot(url: string, allow404 = false): Promise<Snapshot | null> {
  const res = await get(url);
  if (!res.ok && !(allow404 && res.status === 404)) { console.warn(`  skip ${res.status} ${url}`); return null; }
  const raw = await res.text();
  const $ = cheerio.load(raw);

  const head = $('head');
  for (const sel of DROP_HEAD) head.find(sel).remove();
  dropScripts($, head);
  await externalizeStyles($, head);
  const title = head.find('title').text();

  const body = $('body');
  const bodyAttrs = { ...(body.attr() ?? {}) };
  dropScripts($, body);
  await externalizeStyles($, body);

  const html = body.html() ?? '';
  const headerStart = html.indexOf('<header class="et-l et-l--header"');
  const headerEnd = html.indexOf('</header>', headerStart) + '</header>'.length;
  const mainStart = html.indexOf('<div id="et-main-area">');
  const footerStart = html.indexOf('<footer class="et-l et-l--footer"');
  const footerEnd = html.indexOf('</footer>', footerStart) + '</footer>'.length;
  if (headerStart < 0 || footerStart < 0) {
    const whole = localize(html);
    const headHtml = localize(head.html() ?? '');
    collectAssets(whole);
    collectAssets(headHtml);
    return { head: headHtml, bodyAttrs, prefix: '', header: '', main: whole, footer: '', tail: '', title, classic: true };
  }
  if (mainStart < 0) throw new Error(`Unexpected layout on ${url}`);

  // Everything after the footer except the three wrapper closers (#et-main-area, #et-boc, #page-container)
  const tail = html.slice(footerEnd).replace(/^\s*<\/div>\s*<\/div>\s*<\/div>/, '');
  const parts = {
    head: head.html() ?? '',
    prefix: html.slice(0, html.indexOf('<div id="page-container">')),
    header: html.slice(headerStart, headerEnd),
    main: html.slice(mainStart + '<div id="et-main-area">'.length, footerStart),
    footer: html.slice(footerStart, footerEnd),
    tail,
  };
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) {
    parts[k] = localize(parts[k]);
    collectAssets(parts[k]);
  }
  return { ...parts, bodyAttrs, title, classic: false };
}

// Active menu classes are re-applied per page by the Header/Footer components
function neutralHeader(header: string) {
  return header
    .replace(/\s(current-menu-item|current_page_item|current-menu-ancestor|current-menu-parent|current_page_parent|current_page_ancestor)\b/g, '')
    .replace(/\spage_item page-item-\d+/g, '')
    .replace(/\saria-current="page"/g, '');
}

async function downloadAssets() {
  const queue = [...assets];
  const seen = new Set<string>();
  let fetched = 0;
  while (queue.length) {
    const batch = queue.splice(0, 8);
    await Promise.all(batch.map(async (p) => {
      if (seen.has(p)) return;
      seen.add(p);
      const file = path.join(PUBLIC, p);
      let buf: Uint8Array;
      const have = await exists(file);
      if (have) {
        // Already saved, but its url() refs still need checking
        if (!p.endsWith('.css')) return;
        buf = new Uint8Array(await readFile(file));
      } else {
        const res = await get(ORIGIN + encodeURI(p));
        if (!res.ok) { console.warn(`  asset ${res.status} ${p}`); return; }
        buf = new Uint8Array(await res.arrayBuffer());
      }
      if (p.endsWith('.css')) {
        // Resolve url() refs (relative or our own absolute ones) so fonts/images used by CSS come along too
        let css = localize(new TextDecoder().decode(buf));
        for (const m of css.matchAll(/url\((["']?)([^"')]+)\1\)/g)) {
          const ref = m[2];
          if (/^(data:|https?:|\/\/|#)/.test(ref)) continue;
          const abs = new URL(ref, ORIGIN + p).pathname;
          if (!seen.has(abs)) queue.push(abs);
        }
        css = await selfHostFonts(css);
        buf = new TextEncoder().encode(css);
      }
      if (have) return;
      await writeOut(file, buf);
      fetched++;
    }));
  }
  console.log(`assets: ${seen.size} referenced, ${fetched} downloaded`);
}

function flatten(html: string) {
  return html.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

function decodeEntities(s: string) {
  return cheerio.load(`<p>${s}</p>`)('p').text().trim();
}

function yamlString(s: string) {
  return JSON.stringify(s);
}

async function savePage(key: string, route: string, snap: Snapshot) {
  const dir = path.join(WP_DIR, 'pages', key);
  await writeOut(path.join(dir, 'head.html'), snap.head);
  await writeOut(path.join(dir, 'main.html'), snap.main);
  await writeOut(path.join(dir, 'tail.html'), snap.tail);
  await writeOut(path.join(dir, 'meta.json'), JSON.stringify({ route, title: snap.title, bodyAttrs: snap.bodyAttrs, prefix: snap.prefix, classic: snap.classic }, null, 2));
}

async function main() {
  const pages = await getJson<{ slug: string; link: string }[]>(`${ORIGIN}/wp-json/wp/v2/pages?per_page=100&_fields=slug,link`);
  const posts = await getJson<WpPost[]>(`${ORIGIN}/wp-json/wp/v2/posts?per_page=100&_fields=slug,link,date,title,excerpt,categories`);
  const categories = await getJson<WpCategory[]>(`${ORIGIN}/wp-json/wp/v2/categories?per_page=100&_fields=id,slug,name,count`);
  const catById = new Map(categories.map((c) => [c.id, c]));

  const routes: { key: string; route: string }[] = pages.map((p) => {
    const route = new URL(p.link).pathname;
    return { key: route === '/' ? 'home' : route.replace(/^\/|\/$/g, '').replace(/\//g, '__'), route };
  });
  for (const c of categories.filter((c) => c.count > 0)) routes.push({ key: `category__${c.slug}`, route: `/category/${c.slug}/` });

  const headers = new Map<string, number>();
  const footers = new Map<string, number>();
  const tally = (m: Map<string, number>, v: string) => m.set(v, (m.get(v) ?? 0) + 1);

  for (const r of routes) {
    console.log(`page ${r.route}`);
    const snap = await snapshot(ORIGIN + r.route);
    if (!snap) continue;
    if (!snap.classic) {
      tally(headers, neutralHeader(snap.header));
      tally(footers, neutralHeader(snap.footer));
    }
    await savePage(r.key, r.route, snap);
    // Archives page with "Older Entries", keep later pages as layout references
    const older = snap.main.match(/<div class="alignleft"><a href="(\/category\/[^"]+\/page\/\d+\/)">/)?.[1];
    if (older) routes.push({ key: older.replace(/^\/|\/$/g, '').replace(/\//g, '__'), route: older });
  }

  // Every published post, including the two with leftover slugs (renamed via POST_SLUGS): both are real content
  for (const p of posts) {
    const route = new URL(p.link).pathname;
    console.log(`post ${route}`);
    const snap = await snapshot(ORIGIN + route);
    if (!snap) continue;
    tally(headers, neutralHeader(snap.header));
    tally(footers, neutralHeader(snap.footer));
    const $ = cheerio.load(snap.main, null, false);
    // Divi-built posts nest their own layout; classic-editor posts put plain HTML straight in the module
    // Blank lines are dropped so Markdown keeps the whole body as one raw HTML block
    const content = flatten($('.et_pb_post_content_0_tb_body').first().html() ?? '');
    const image = $('.et_pb_image_0_tb_body img').first();
    const cats = p.categories.map((id) => catById.get(id)).filter((c): c is WpCategory => !!c && c.slug !== 'uncategorized');
    const front = [
      '---',
      `title: ${yamlString(decodeEntities(p.title.rendered))}`,
      `date: ${p.date}`,
      `categories: [${cats.map((c) => yamlString(c.slug)).join(', ')}]`,
      image.length ? `image: ${yamlString(image.attr('src') ?? '')}` : null,
      image.length ? `imageAlt: ${yamlString(image.attr('alt') ?? '')}` : null,
      `excerpt: ${yamlString(decodeEntities(p.excerpt.rendered))}`,
      `wpKey: ${yamlString(p.slug)}`,
      '---',
      '',
    ].filter((l) => l !== null).join('\n');
    await writeOut(path.join(POSTS_DIR, `${POST_SLUGS[p.slug] ?? p.slug}.md`), front + content + '\n');
    const dir = path.join(WP_DIR, 'posts', p.slug);
    await writeOut(path.join(dir, 'head.html'), snap.head);
    await writeOut(path.join(dir, 'tail.html'), snap.tail);
    await writeOut(path.join(dir, 'meta.json'), JSON.stringify({ route, title: snap.title, bodyAttrs: snap.bodyAttrs, prefix: snap.prefix }, null, 2));
    // Kept for side-by-side checks of the post template
    await writeOut(path.join(dir, 'main.reference.html'), snap.main);
  }

  // WordPress's designed "not found" page, served by Cloudflare for any unknown URL
  console.log('page 404');
  const notFound = await snapshot(`${ORIGIN}/gz-import-missing-page/`, true);
  // Not tallied: WordPress drops a border class on this page only, it uses the shared header/footer like the rest
  if (notFound) await savePage('404', '/404/', notFound);

  CONTENT_FIXES.forEach(([from], i) => {
    if (!fixesUsed.has(i)) console.warn(`content fix ${i + 1} matched nothing, check it: ${String(from).slice(0, 80)}`);
  });

  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  const [header] = top(headers);
  const [footer] = top(footers);
  await writeOut(path.join(WP_DIR, 'header.html'), header[0]);
  await writeOut(path.join(WP_DIR, 'footer.html'), footer[0]);
  console.log(`header variants: ${headers.size} (shared one used on ${header[1]} pages)`);
  console.log(`footer variants: ${footers.size} (shared one used on ${footer[1]} pages)`);
  if (footers.size > 1) {
    for (const [f, n] of top(footers).slice(1)) await writeOut(path.join(WP_DIR, 'footer-variants', `${hash(f)}-${n}.html`), f);
  }

  await downloadAssets();
}

main().catch((e) => { console.error(e); process.exit(1); });
