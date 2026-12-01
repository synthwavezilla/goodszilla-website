// Brand colours too light to read on white, swapped for the nearest shade that passes WCAG AA (4.5:1)
const TEXT = new Map([
  ['#4694c4', '#3378a1'],
  ['#59a3d1', '#2e78a5'],
  ['#688daf', '#507597'],
  ['#5ba9c1', '#367a8e'],
]);
const ORANGE = '#ff9872';
const DARK_ORANGE = '#c2410c';
const FOOTER_GREY = '#808080';

const isWhite = (v: string) => /^(#fff|#ffffff|white)$/i.test(v.trim());
const hex = (v: string) => v.trim().toLowerCase();
const TEXT_COLOR = /(?<![\w-])color\s*:\s*(#[0-9a-f]{3,6})/gi;
const BG_COLOR = /(background(?:-color)?\s*:\s*)(#[0-9a-f]{6})/gi;

// Only text colours and the backgrounds behind white button text change, decorative colours stay as they are
function fixRule(selector: string, body: string) {
  // The footer is dark: its light blue already reads well, only its grey text is too dim
  const dark = /_tb_footer|#main-footer|#footer-bottom|#footer-info/.test(selector);
  const white = [...body.matchAll(TEXT_COLOR)].some((m) => isWhite(m[1]));
  const button = white || /button|btn/i.test(selector);
  let out = body.replace(BG_COLOR, (m, prop: string, c: string) => (button && (white || !dark) && TEXT.has(hex(c)) ? prop + TEXT.get(hex(c)) : m));
  out = out.replace(TEXT_COLOR, (m, c: string) => {
    const k = hex(c);
    if (TEXT.has(k) && !dark) return m.replace(c, TEXT.get(k)!);
    if (k === ORANGE && /post-categories|post-meta|post-date/.test(selector)) return m.replace(c, DARK_ORANGE);
    if (/^#666(666)?$/.test(k) && dark) return m.replace(c, FOOTER_GREY);
    return m;
  });
  return out;
}

export function fixCss(css: string) {
  return css.replace(/([^{}]+)\{([^{}]*)\}/g, (_, sel: string, body: string) => `${sel}{${fixRule(sel, body)}}`);
}

// Inline style="" attributes and <style> blocks in the pages
export function fixHtml(html: string) {
  return html
    .replace(/<style([^>]*)>([\s\S]*?)<\/style>/g, (_, attrs: string, css: string) => `<style${attrs}>${fixCss(css)}</style>`)
    .replace(/style="([^"]*)"/g, (_, css: string) => `style="${fixRule('', css)}"`);
}
