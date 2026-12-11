// Reusable gallery: each page supplies its own media and thumbnail markup.
document.querySelectorAll('[data-product-gallery]').forEach(gallery => {
  const media = [...gallery.querySelectorAll('[data-gallery-media]')];
  const thumbnails = [...gallery.querySelectorAll('[data-gallery-thumbnail]')];
  const previous = gallery.querySelector('[data-gallery-previous]');
  const next = gallery.querySelector('[data-gallery-next]');
  const status = gallery.querySelector('[data-gallery-status]');
  const stage = gallery.querySelector('[data-gallery-stage]');
  if (!media.length || thumbnails.length !== media.length) return;
  let current = 0;
  const show = index => {
    media[current].pause?.();
    current = (index + media.length) % media.length;
    media.forEach((item, i) => {
      item.hidden = i !== current;
      item.classList.toggle('is-selected', i === current);
    });
    const selected = media[current];
    // Play selected videos silently; native controls remain available if playback is blocked.
    if (selected.matches('video')) selected.muted = true;
    if (selected.dataset.src && !selected.getAttribute('src')) selected.src = selected.dataset.src;
    if (selected.matches('video')) selected.play().catch(() => {});
    stage.style.removeProperty('--zoom-x');
    stage.style.removeProperty('--zoom-y');
    thumbnails.forEach((button, i) => button.setAttribute('aria-pressed', String(i === current)));
    const description = document.createElement('span');
    description.className = 'visually-hidden';
    description.textContent = ` — ${selected.alt || selected.getAttribute('aria-label')}`;
    status.replaceChildren(`${current + 1} / ${media.length}`, description);
  };
  previous.hidden = next.hidden = media.length < 2;
  gallery.querySelector('[data-gallery-thumbnails]').hidden = false;
  status.firstChild.textContent = `${current + 1} / ${media.length}`;
  previous.addEventListener('click', () => show(current - 1));
  next.addEventListener('click', () => show(current + 1));
  thumbnails.forEach((button, index) => button.addEventListener('click', () => show(index)));
  gallery.addEventListener('keydown', event => {
    if (event.target.closest('video, [data-gallery-previous], [data-gallery-next]')) return; // Preserve native control shortcuts.
    const index = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: media.length - 1 }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    show(index);
    if (event.target.matches('[data-gallery-thumbnail]')) thumbnails[current].focus();
  });
  // Follow the pointer so visitors can inspect the whole enlarged photograph.
  const hoverZoom = window.matchMedia('(hover: hover) and (pointer: fine)');
  stage.addEventListener('pointermove', event => {
    if (!hoverZoom.matches || !media[current].matches('img')) return;
    const bounds = stage.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, (event.clientX - bounds.left) / bounds.width * 100));
    const y = Math.max(0, Math.min(100, (event.clientY - bounds.top) / bounds.height * 100));
    stage.style.setProperty('--zoom-x', `${x}%`);
    stage.style.setProperty('--zoom-y', `${y}%`);
  });
  stage.addEventListener('pointerleave', () => {
    stage.style.removeProperty('--zoom-x');
    stage.style.removeProperty('--zoom-y');
  });
  let start = null;
  stage.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || event.target.closest('video')) return;
    start = { x: event.clientX, y: event.clientY, id: event.pointerId };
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
