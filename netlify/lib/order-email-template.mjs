const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export function renderOrderEmail({ subject, text }) {
  const paragraphs = text.split(/\n\n+/).map((paragraph) =>
    '<p style="margin:0 0 16px;line-height:1.55">' + escape(paragraph).replaceAll("\n", "<br>") + "</p>").join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;background:#fbf9f7;color:#59280a;font-family:Georgia,serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fbf9f7">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #a58754">
<tr><td align="center" style="padding:22px 18px;background:#59280a;color:#fbf9f7;font-size:24px">Cédille &amp; Co. Jewelry</td></tr>
<tr><td style="padding:24px;font-size:16px">
<h1 style="margin:0 0 20px;font-size:25px;font-weight:normal">${escape(subject)}</h1>
${paragraphs}
<p style="margin:22px 0 0"><a href="https://cedilleandco.com/contact.html" style="color:#59280a">Contact Cédille &amp; Co.</a></p>
</td></tr></table></td></tr></table></body></html>`;
}
