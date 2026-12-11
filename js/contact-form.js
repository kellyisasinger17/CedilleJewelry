// Native POST remains available when JavaScript is unavailable.
(() => {
  'use strict';
  const form = document.getElementById('contact-form');
  if (!form || !window.fetch || !window.FormData) return;
  const button = form.querySelector('[type="submit"]');
  const status = document.getElementById('contact-status');
  const buttonText = button.textContent;
  let sending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending || !form.reportValidity()) return;
    sending = true;
    button.disabled = true;
    button.textContent = 'SENDING...';
    status.textContent = 'Sending your correspondence…';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('Submission failed');
      window.location.assign('thankyou.html');
    } catch {
      status.textContent = 'We were unable to send your correspondence. Please try again in a moment.';
      sending = false;
      button.disabled = false;
      button.textContent = buttonText;
    }
  });
})();
