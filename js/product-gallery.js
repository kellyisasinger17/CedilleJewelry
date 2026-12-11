// Shared enhancement; the product photograph remains available without JavaScript.
document.querySelectorAll('[data-gallery]').forEach(gallery => {
  const media = [...gallery.querySelectorAll('[data-media]')];
  const thumbnails = [...gallery.querySelectorAll('[data-thumbnail]')];
  const status = gallery.querySelector('[role="status"]');
  const stage = gallery.querySelector('.product-photos');
  let current = 0;
  function show(index) {
    media[current].pause?.();
    current = (index + media.length) % media.length;
    media.forEach((item, i) => { item.hidden = i !== current; });
    const item = media[current];
    // Selecting a film loads it, but never starts playback or sound automatically.
    if (item.dataset.src && !item.getAttribute('src')) item.src = item.dataset.src;
    thumbnails.forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
    status.textContent = `Media ${current + 1} of ${media.length}: ${item.alt || item.getAttribute('aria-label')}`;
  }
  thumbnails.forEach((button, i) => button.addEventListener('click', () => show(i)));
  gallery.querySelector('[data-previous]').addEventListener('click', () => show(current - 1));
  gallery.querySelector('[data-next]').addEventListener('click', () => show(current + 1));
  gallery.addEventListener('keydown', event => {
    // Preserve native video keyboard controls.
    if (event.target.closest('video')) return;
    const index = {ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: media.length - 1}[event.key];
    if (index === undefined) return;
    event.preventDefault();
    show(index);
    if (event.target.matches('[data-thumbnail]')) thumbnails[current].focus();
  });
  let start;
  stage.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || event.target.closest('video')) return;
    start = {x: event.clientX, y: event.clientY, id: event.pointerId};
  });
  stage.addEventListener('pointerup', event => {
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(current + (dx < 0 ? 1 : -1));
    start = null;
  });
  stage.addEventListener('pointercancel', () => { start = null; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) media[current].pause?.(); });
  window.addEventListener('pagehide', () => media[current].pause?.());
});
