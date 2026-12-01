// Swaps the YouTube thumbnail (see optimizePage) for the real player when it's clicked
document.addEventListener('click', (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>('button.gz-video');
  if (!button) return;
  const iframe = document.createElement('iframe');
  iframe.src = `https://www.youtube-nocookie.com/embed/${button.dataset.video}?autoplay=1`;
  iframe.title = button.dataset.title ?? '';
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allowFullscreen = true;
  iframe.className = 'gz-video';
  button.replaceWith(iframe);
  iframe.focus();
});
