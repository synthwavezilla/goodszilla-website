import type { AstroIntegration } from 'astro';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixCss, fixHtml } from './contrast';
import { bundleCss } from './css-bundle';

async function* walk(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

async function rewrite(file: string, fn: (text: string) => string | Promise<string>) {
  const text = await readFile(file, 'utf8');
  const next = await fn(text);
  if (next !== text) await writeFile(file, next);
  return next !== text;
}

// Runs on the built site so the WordPress snapshot in src/ and public/ stays untouched
export default function postbuild(): AstroIntegration {
  return {
    name: 'goodszilla-postbuild',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const dist = fileURLToPath(dir);
        const files: string[] = [];
        for await (const f of walk(dist)) if (/\.(css|html)$/.test(f)) files.push(f);

        // Contrast first, so the bundles are built from the fixed CSS
        let fixed = 0;
        for (const f of files) if (await rewrite(f, f.endsWith('.css') ? fixCss : fixHtml)) fixed++;

        const bundles = new Map<string, string>();
        let pages = 0;
        for (const f of files.filter((f) => f.endsWith('.html'))) if (await rewrite(f, (t) => bundleCss(dist, t, bundles))) pages++;

        logger.info(`contrast fixes in ${fixed} files, CSS bundled on ${pages} pages (${bundles.size} bundles)`);
      },
    },
  };
}
