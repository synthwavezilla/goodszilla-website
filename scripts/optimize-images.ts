// Makes WebP copies of the WordPress uploads and points pages and CSS at them. Run after `npm run import:wp`.
// Originals stay in place so old links to them keep working.
import { readdir, readFile, writeFile, stat, access } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(PUBLIC, 'wp-content', 'uploads');
// Files that reference images: the page snapshots, posts and the snapshotted CSS
const TEXT_DIRS = [path.join(ROOT, 'src', 'wp'), path.join(ROOT, 'src', 'content', 'posts'), path.join(PUBLIC, 'css'), path.join(PUBLIC, 'wp-content', 'et-cache')];
// WordPress site icons: apple-touch-icon and the Windows tile must stay PNG
const KEEP = /^cropped-/;
// Wider than any screen shows; one 6049px upload took seconds to decode
const MAX_WIDTH = 2560;

async function* walk(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

const exists = (p: string) => access(p).then(() => true, () => false);

let made = 0, saved = 0;
const webp = new Set<string>();
for await (const file of walk(UPLOADS)) {
  if (!/\.(png|jpe?g)$/i.test(file) || KEEP.test(path.basename(file))) continue;
  const out = file.replace(/\.(png|jpe?g)$/i, '.webp');
  if (!(await exists(out))) {
    const png = /\.png$/i.test(file);
    const buf = await sharp(file).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp(png ? { quality: 85, alphaQuality: 90, effort: 6 } : { quality: 78, effort: 6 }).toBuffer();
    const before = (await stat(file)).size;
    // Only keep it if it's clearly smaller
    if (buf.length > before * 0.9) continue;
    await writeFile(out, buf);
    made++;
    saved += before - buf.length;
  }
  webp.add(path.relative(PUBLIC, file).split(path.sep).join('/'));
}

// Matches /wp-content/uploads/... and the JSON-escaped \/wp-content\/uploads\/... Divi puts in data attributes
const REF = /((?:\\?\/)wp-content\\?\/uploads\\?\/[^"'()\s,]+?)\.(png|jpe?g)(?=[?"'()\s,&]|$)/gi;
let files = 0;
for (const dir of TEXT_DIRS) {
  if (!(await exists(dir))) continue;
  for await (const file of walk(dir)) {
    if (!/\.(html|md|css)$/.test(file)) continue;
    const text = await readFile(file, 'utf8');
    const next = text.replace(REF, (m, base: string, ext: string) => (webp.has(`${base}.${ext}`.replace(/\\\//g, '/').replace(/^\//, '')) ? `${base}.webp` : m));
    if (next !== text) {
      await writeFile(file, next);
      files++;
    }
  }
}

console.log(`${made} WebP files made (${Math.round(saved / 1024)} KB smaller), ${webp.size} images now served as WebP, ${files} files updated`);
