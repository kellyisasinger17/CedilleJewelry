(() => {
  'use strict';
  const menu = document.getElementById('primaryNav');
  const toggle = document.querySelector('[aria-controls="primaryNav"]');
  if (!menu || !toggle) return;
  const mobile = window.matchMedia('(max-width: 991.98px)');
  const dropdowns = [...menu.querySelectorAll('.nav-dropdown')];
  const closeDropdowns = except => dropdowns.forEach(item => {
    if (item !== except) item.open = false;
  });
  const setOpen = open => {
    menu.hidden = mobile.matches && !open;
    toggle.setAttribute('aria-expanded', String(!menu.hidden));
    if (menu.hidden) closeDropdowns();
  };
  const syncLayout = () => {
    if (!mobile.matches && document.activeElement === toggle) menu.querySelector('a')?.focus();
    if (mobile.matches && menu.contains(document.activeElement)) toggle.focus();
    toggle.hidden = !mobile.matches;
    closeDropdowns();
    setOpen(!mobile.matches);
  };
  toggle.addEventListener('click', () => setOpen(menu.hidden));
  menu.addEventListener('click', event => {
    if (!event.target.closest('a')) return;
    closeDropdowns();
    if (mobile.matches) setOpen(false);
  });
  dropdowns.forEach(item => {
    item.addEventListener('toggle', () => {
      if (item.open) closeDropdowns(item);
    });
    item.addEventListener('focusout', event => {
      if (event.relatedTarget && !item.contains(event.relatedTarget)) item.open = false;
    });
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target)) closeDropdowns();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const openDropdown = dropdowns.find(item => item.open);
    if (openDropdown) {
      openDropdown.open = false;
      openDropdown.querySelector('summary').focus();
    } else if (mobile.matches && !menu.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  mobile.addEventListener('change', syncLayout);
  syncLayout();
})();

// Deep links enhance legal and FAQ disclosures; native toggling needs no script.
(() => {
  'use strict';
  const revealPolicy = () => {
    let id;
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
    if (!id) return;
    const policy = document.getElementById(id);
    if (!policy?.matches(':is(.legal-main,.faq-main) details.legal-policy')) return;
    policy.open = true;
    window.requestAnimationFrame(() => {
      policy.querySelector('summary').focus({ preventScroll: true });
      policy.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  };
  window.addEventListener('hashchange', revealPolicy);
  // Clicking an unchanged hash does not dispatch hashchange. Reopen it too.
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin === window.location.origin && url.pathname === window.location.pathname && url.search === window.location.search && url.hash === window.location.hash) revealPolicy();
  });
  revealPolicy();
})();

// Label the third-party iframe when Instagram replaces its supplied blockquote.
(() => {
  const embed = document.getElementById('instagram-embed');
  if (!embed) return;
  const labelFrames = () => {
    embed.querySelectorAll('iframe').forEach(frame => {
      if (!frame.title.trim()) frame.title = 'Cédille & Co. Jewelry on Instagram';
    });
  };
  new MutationObserver(labelFrames).observe(embed, { childList: true, subtree: true });
  labelFrames();
})();
