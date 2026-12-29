/** The frame of the small pages behind the links of the welcome mail (remove me, answer two questions): dark like the landing page, nothing else on it. */
import type { Lang } from "../lib/landing-i18n";
import { FONT_FACE } from "../lib/landing-page";

export const shell = (lang: Lang, title: string, body: string): string => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title.replace(/</g, "&lt;")}</title>
<style>
  ${FONT_FACE}
  body{margin:0;font:16px/1.55 "Plus Jakarta Sans",system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#101426;color:#f7f8fc;display:grid;place-items:center;min-height:100vh;padding:24px}
  main{width:100%;max-width:480px;background:#171c33;border-radius:16px;padding:32px;border:1px solid #262d4d}
  h1{font-size:22px;margin:0 0 12px} p{margin:0 0 10px;color:#aab1d3} a{color:#b8f23d}
  button{font:inherit;font-weight:700;padding:11px 20px;border:0;border-radius:10px;background:#b8f23d;color:#101426;cursor:pointer;margin-top:12px}
  fieldset{border:0;margin:14px 0 0;padding:0;min-width:0} legend{padding:0;margin:0 0 8px;font-weight:700;color:#f7f8fc}
  .chips{display:flex;flex-wrap:wrap;gap:8px} .chip{position:relative;display:inline-flex}
  .chip input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
  .chip span{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border:1.5px solid rgba(255,255,255,.26);border-radius:999px;font-size:14.5px;font-weight:600;color:#f7f8fc}
  .chip input:checked+span{border-color:#b8f23d;background:rgba(184,242,61,.14)}
  .chip input:focus-visible+span{outline:3px solid #7d96ff;outline-offset:2px}
  label.l{display:block;margin:16px 0 6px;font-weight:700;color:#f7f8fc}
  input[type=text]{display:block;width:100%;box-sizing:border-box;padding:12px 13px;border:1.5px solid rgba(255,255,255,.26);border-radius:10px;background:rgba(255,255,255,.07);color:#fff;font:inherit}
  .back{margin-top:18px;font-size:14px}
</style></head><body><main>${body}</main></body></html>`;
