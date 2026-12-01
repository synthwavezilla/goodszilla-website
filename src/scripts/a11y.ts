// Divi and Swiper build slider controls in the browser without accessible names; fix them as they appear
function fix() {
  document.querySelectorAll('a.et-pb-arrow-prev:not([aria-label])').forEach((a) => a.setAttribute('aria-label', 'Previous slide'));
  document.querySelectorAll('a.et-pb-arrow-next:not([aria-label])').forEach((a) => a.setAttribute('aria-label', 'Next slide'));
  document.querySelectorAll('.et-pb-controllers').forEach((c) =>
    c.querySelectorAll('a:not([aria-label])').forEach((a, i) => a.setAttribute('aria-label', `Show slide ${i + 1}`)),
  );
  // Swiper marks slides role="group", which isn't allowed on <article>; aria-roledescription still says "slide"
  document.querySelectorAll('article[role="group"]').forEach((el) => el.removeAttribute('role'));
}

let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    fix();
  });
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['role'] });
fix();
