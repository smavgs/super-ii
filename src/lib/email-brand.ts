export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

// Table layout, an actual brand asset and plain text alternatives work in email
// clients without depending on the website's fonts, JavaScript or CSS.
export function brandedEmail(section: string, body: string, footer: string, locale: 'en'|'ru'|'zh-CN' = 'en'): string {
  const language=['en','ru','zh-CN'].includes(locale)?locale:'en';
  return `<!doctype html><html lang="${language}"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f5f3ed;color:#15263b;font-family:Arial,sans-serif;line-height:1.6"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 12px"><table role="presentation" width="580" cellspacing="0" cellpadding="0" style="width:100%;max-width:580px;background:#fff;border:2px solid #15263b"><tr><td style="padding:22px;background:#ffdf20;border-bottom:2px solid #15263b"><img src="https://superii.site/brand/super-ii-logo.png" width="64" height="64" alt="Super ii" style="vertical-align:middle;border:0"><span style="display:inline-block;vertical-align:middle;padding-left:14px;font-size:22px;font-weight:700">Super ii<br><span style="font-size:14px">${escapeEmailHtml(section)}</span></span></td></tr><tr><td style="padding:24px;overflow-wrap:anywhere">${body}</td></tr><tr><td style="padding:18px 24px;border-top:1px solid #d5dbe1;font-size:13px">${footer}<p style="margin-bottom:0"><a href="https://superii.site" style="color:#15263b">Open super intelligence, built together.</a></p></td></tr></table></td></tr></table></body></html>`;
}
