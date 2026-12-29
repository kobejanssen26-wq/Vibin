/**
 * "Remove me from the list": GET /optout/s/:token shows a confirm button, POST /optout/s/:token removes the address.
 *
 * The link is in every welcome mail. A GET never changes anything (mail scanners and link previews open every URL in a mail); the one-click
 * `List-Unsubscribe-Post` of mail programs sends the POST. The token is an HMAC over the sign-up's id, so it cannot be guessed or forged.
 * The row stays as a "do not mail" note (no new welcome mail, not counted on the page); only the owner can delete it for good.
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { readOptoutToken } from "../lib/signup-mail";
import { isSignupId } from "../lib/signups";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
<style>
  body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#101426;color:#f7f8fc;display:grid;place-items:center;min-height:100vh;padding:24px}
  main{max-width:460px;background:#171c33;border-radius:16px;padding:32px;border:1px solid #262d4d}
  h1{font-size:22px;margin:0 0 12px} p{margin:0 0 10px;color:#aab1d3} a{color:#b8f23d}
  button{font:inherit;font-weight:700;padding:11px 20px;border:0;border-radius:10px;background:#b8f23d;color:#101426;cursor:pointer;margin-top:12px}
</style></head><body><main>${body}</main></body></html>`;

async function handle(c: import("hono").Context<Ctx>, commit: boolean): Promise<Response> {
  const html = (title: string, body: string, status = 200) =>
    c.html(page(title, body), status as 200, { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
  await rateLimit(c.env, "optout-s", clientIp(c.req.raw), 40, 3600);

  const token = c.req.param("token") ?? "";
  const id = c.env.ENCRYPTION_KEY && token.length <= 120 ? await readOptoutToken(c.env.ENCRYPTION_KEY, token) : null;
  if (!id || !isSignupId(id)) {
    return html("Link not valid", "<h1>This link is not valid</h1><p>Send us an email with “unsubscribe” if you don’t want to hear from us.</p>", 400);
  }
  if (!commit) {
    return html(
      "Remove me from the list",
      `<h1>Remove this address from the list?</h1><p>You won’t hear from us about VIBIN anymore. Nothing changes until you click.</p>
<form method="post"><button type="submit">Yes, remove me</button></form>`,
    );
  }
  // Idempotent: a second click, or a person the owner already deleted, gets the same answer.
  await c.env.DB.prepare("UPDATE signups SET unsubscribed_at = coalesce(unsubscribed_at, ?2) WHERE id = ?1 AND kind = 'user'")
    .bind(id, Math.floor(Date.now() / 1000))
    .run();
  return html("Removed", "<h1>You’re off the list</h1><p>We won’t email this address about VIBIN again.</p><p>Removed by accident? Write to <a href=\"mailto:contact@vibin.be\">contact@vibin.be</a>.</p>");
}

app.get("/:token", (c) => handle(c, false));
app.post("/:token", (c) => handle(c, true));

export default app;
