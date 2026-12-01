import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const LINK = /<link rel="stylesheet"([^>]*?) href="(\/[^"]+\.css)(?:\?[^"]*)?"([^>]*)>\n?/g;
// Divi's late-CSS loader inserts after this element, so the bundle keeps its id
const ANCHOR_ID = 'divi-style-inline-inline-css';

// url() paths inside a stylesheet are relative to that file; the bundle lives elsewhere
function absoluteUrls(css: string, href: string) {
  const base = path.posix.dirname(href) + '/';
  return css
    .replace(/@charset\s+"[^"]*";/gi, '')
    .replace(/url\(\s*(["']?)(?!data:|https?:|\/|#)([^"')]+)\1\s*\)/g, (_, q: string, rel: string) => `url(${q}${path.posix.normalize(base + rel)}${q})`);
}

// Merges each page's <head> stylesheets into one file: one blocking request instead of ~25
export async function bundleCss(dist: string, html: string, cache: Map<string, string>) {
  const end = html.indexOf('</head>');
  if (end < 0) return html;
  const head = html.slice(0, end);
  const links = [...head.matchAll(LINK)];
  if (links.length < 2) return html;

  const parts: string[] = [];
  for (const [, , href, rest] of links) {
    if (/media="(?!all")/.test(rest)) return html;
    parts.push(`/* ${href} */\n` + absoluteUrls(await readFile(path.join(dist, href), 'utf8'), href));
  }
  const css = parts.join('\n');
  const name = `/css/bundle/${createHash('sha256').update(css).digest('hex').slice(0, 16)}.css`;
  if (!cache.has(name)) {
    await mkdir(path.join(dist, 'css', 'bundle'), { recursive: true });
    await writeFile(path.join(dist, name), css);
    cache.set(name, css);
  }

  let first = true;
  const newHead = head.replace(LINK, () => {
    if (!first) return '';
    first = false;
    return `<link rel="stylesheet" id="${ANCHOR_ID}" href="${name}">\n`;
  });
  return newHead + html.slice(end);
}
