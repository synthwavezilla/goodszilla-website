import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';

const PUBLIC = path.join(process.cwd(), 'public');

const JQUERY = [
  /<script type="text\/javascript" src="\/wp-includes\/js\/jquery\/jquery\.min\.js[^"]*" id="jquery-core-js"><\/script>\n?/,
  /<script type="text\/javascript" src="\/wp-includes\/js\/jquery\/jquery-migrate\.min\.js[^"]*" id="jquery-migrate-js"><\/script>\n?/,
  /<script type="text\/javascript" id="jquery-js-after">[\s\S]*?<\/script>\n?/,
];

function localFile(href: string) {
  const file = path.join(PUBLIC, decodeURI(href.split('?')[0]));
  return file.startsWith(PUBLIC) && existsSync(file) ? file : undefined;
}

// The first section's background is the hero, which Lighthouse reports as the LCP element
function heroImage(head: string) {
  for (const [, href] of head.matchAll(/<link rel="(?:stylesheet|preload)"[^>]*? href="(\/[^"]+\.css[^"]*)"/g)) {
    const file = localFile(href);
    if (!file) continue;
    const m = readFileSync(file, 'utf8').match(/\.et_pb_section_0(?![\w-])[^{}]*\{[^}]*?background-image:[^};]*?url\(["']?(\/[^"')]+)["']?\)/);
    if (m && localFile(m[1])) return m[1];
  }
}

// Quicksand (headings) arriving after first paint reflowed the page; preloading its WOFF2 files avoids that
function headingFonts(head: string) {
  const href = head.match(/<link rel="stylesheet" id="et-builder-googlefonts-cached-inline" href="([^"]+)"/)?.[1];
  const file = href && localFile(href);
  if (!file) return [];
  const fonts = [...readFileSync(file, 'utf8').matchAll(/@font-face\s*\{([^}]*)\}/g)]
    .map((m) => m[1])
    // 400-700 are the weights in use; 300 only appears in the odd quote
    .filter((b) => /font-family:\s*'Quicksand'/.test(b) && /font-style:\s*normal/.test(b) && /font-weight:\s*[4-7]00/.test(b))
    .map((b) => b.match(/url\((\/[^)]+\.woff2)\)/)?.[1])
    .filter((u): u is string => !!u);
  return [...new Set(fonts)];
}

// Speed and accessibility fixes that keep the page looking the same
export function optimizePage(rawHead: string, rawBody: string) {
  let head = rawHead
    // Divi blocked pinch zoom, which fails accessibility checks
    .replace(/,\s*maximum-scale=[\d.]+,\s*user-scalable=\w+/, '')
    // Divi loaded part of its CSS late, so the page jumped once it arrived (layout shift, late hero image)
    .replace(/<link rel="preload" as="style"( id="[^"]*") href="([^"]*)" onload="[^"]*">/g, '<link rel="stylesheet"$1 href="$2">')
    .replace(/<link rel="preload"( id="[^"]*") href="([^"]*)" as="style" media="all" onload="[^"]*">/g, '<link rel="stylesheet"$1 href="$2">');

  // jQuery blocked rendering from <head>; Divi's own stub there queues early jQuery() calls until it loads (Divi's "defer jQuery" option)
  const moved: string[] = [];
  if (JQUERY.every((re) => re.test(head))) {
    for (const re of JQUERY) head = head.replace(re, (s) => (moved.push(s), ''));
  }
  let body = rawBody;
  if (moved.length) {
    let i = body.search(/<script[^>]* src="\/wp-(?:content|includes)\//);
    if (i < 0) i = body.length;
    // Divi's stub replays queued callbacks from their source text, which breaks any that use outer variables.
    // Inline scripts above the new jQuery spot wait for DOMContentLoaded instead, when the real jQuery is there.
    const before = body
      .slice(0, i)
      .replace(/<script((?: type="text\/javascript")?)>([\s\S]*?)<\/script>/g, (m, attrs: string, js: string) =>
        /\bjQuery\b|\$\(/.test(js) ? `<script${attrs}>document.addEventListener('DOMContentLoaded', function () {${js}});</script>` : m,
      );
    body = before + moved.join('') + body.slice(i);
  }

  // Divi's "late" and "deferred" CSS (header, title banner) arrived after the content and made posts jump; load them with the rest
  const lateCss: string[] = [];
  body = body
    .replace(/<script type="application\/javascript">\s*\(function\(\) \{\s*var file\s*=\s*\["([^"]+)"\];[\s\S]*?<\/script>/, (_, file: string) => {
      lateCss.push(`<link rel="stylesheet" id="et-dynamic-late-css" href="${file.replace(/\\\//g, '/')}">`);
      return '';
    })
    // WordPress also prints plugin stylesheets at the end of the body, after the content they style has painted
    .replace(/<link rel="stylesheet"[^>]*>\n?/g, (link) => (lateCss.push(link.trim().replace(/ media="(?:none)?"(?: onload="[^"]*")?/, '')), ''))
    // YouTube's player sets third-party cookies and loads ~1 MB up front; show its thumbnail and load the player on click
    .replace(/<iframe [^>]*?title="([^"]*)"[^>]*? src="https:\/\/www\.youtube\.com\/embed\/([\w-]+)[^"]*"[^>]*><\/iframe>/g, (m, title: string, id: string) =>
      localFile(`/images/video/${id}.webp`)
        ? `<button type="button" class="gz-video" data-video="${id}" data-title="${title}" aria-label="Play video: ${title}"><img src="/images/video/${id}.webp" alt="" loading="lazy" width="1280" height="720"><svg viewBox="0 0 68 48" width="68" height="48" aria-hidden="true"><path d="M66.5 7.7a8.5 8.5 0 0 0-6-6C55.3.3 34 .3 34 .3S12.7.3 7.4 1.7a8.5 8.5 0 0 0-6 6C0 13 0 24 0 24s0 11 1.4 16.3a8.5 8.5 0 0 0 6 6C12.7 47.7 34 47.7 34 47.7s21.3 0 26.6-1.4a8.5 8.5 0 0 0 6-6C68 35 68 24 68 24s0-11-1.5-16.3z" fill="#f00"/><path d="M45 24 27 14v20" fill="#fff"/></svg></button>`
        : m.replace('https://www.youtube.com/embed/', 'https://www.youtube-nocookie.com/embed/'),
    );
  if (lateCss.length) head = `${head.trimEnd()}\n${lateCss.join('\n')}\n`;

  const preloads = headingFonts(head).map((f) => `<link rel="preload" as="font" type="font/woff2" href="${f}" crossorigin>`);
  const hero = heroImage(head);
  if (hero) preloads.unshift(`<link rel="preload" as="image" href="${hero}" fetchpriority="high">`);
  if (preloads.length) head = head.replace(/(<meta charset="[^"]*">)/, `$1\n${preloads.join('\n')}`);

  return { head, body: fixHeadingOrder(body) };
}

// Divi modules use h5/h6 for styling; screen readers get the level that follows the previous heading
function fixHeadingOrder(html: string) {
  const $ = cheerio.load(html, null, false);
  let prevTag = 0;
  let prev = 0;
  $('h1, h2, h3, h4, h5, h6').each((_, el) => {
    const tag = Number(el.tagName[1]);
    // Siblings with the same tag keep the same level
    const level = tag === prevTag ? prev : prev && tag > prev + 1 ? prev + 1 : tag;
    if (level !== tag) $(el).attr('aria-level', String(level));
    prevTag = tag;
    prev = level;
  });
  return $.html();
}
