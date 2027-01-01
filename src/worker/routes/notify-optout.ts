/**
 * The "no more e-mails" link in every notification mail: GET asks, POST does it (mail programs send the one-click POST).
 * The token is an HMAC over the person and the kind of message, so it cannot be guessed.
 */
import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { notificationPrefs, users } from "../db/schema";
import { clientIp, rateLimit } from "../lib/ratelimit";
import { verifyOptOut } from "../lib/outreach-core";
import { MESSAGE_KINDS } from "../lib/outbox";
import { trackNow } from "../lib/analytics";
import { normLang } from "../lib/landing-i18n";
import { shell } from "./signup-pages";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

const COPY = {
  nl: {
    title: "Geen mails meer?",
    text: "Kies wat je niet meer per mail wil krijgen. In de app zet je het weer aan.",
    one: "Geen mails meer van dit soort",
    all: "Helemaal geen meldingsmails",
    done: "Gedaan. Je krijgt deze mails niet meer.",
    bad: "Deze link werkt niet.",
  },
  fr: {
    title: "Ne plus recevoir ces e-mails ?",
    text: "Choisissez ce que vous ne voulez plus recevoir par e-mail. Vous pourrez le réactiver dans l'appli.",
    one: "Plus d'e-mails de ce type",
    all: "Aucun e-mail de notification",
    done: "C'est fait. Vous ne recevrez plus ces e-mails.",
    bad: "Ce lien ne fonctionne pas.",
  },
  en: {
    title: "Stop these e-mails?",
    text: "Choose what you no longer want by e-mail. You can switch it back on in the app.",
    one: "No more e-mails of this kind",
    all: "No notification e-mails at all",
    done: "Done. You won't get these e-mails any more.",
    bad: "This link doesn't work.",
  },
};

async function handle(c: Context<Ctx>, commit: boolean): Promise<Response> {
  await rateLimit(c.env, "optout-n", clientIp(c.req.raw), 40, 3600);
  const token = c.req.param("token") ?? "";
  const id = c.env.ENCRYPTION_KEY && token.length <= 160 ? await verifyOptOut(c.env.ENCRYPTION_KEY, token) : null;
  const [tag, userId, kind] = id?.split(":") ?? [];
  const db = createDb(c.env);
  const user = tag === "nm" && userId ? await db.query.users.findFirst({ where: eq(users.id, userId), columns: { lang: true } }) : undefined;
  const lang = normLang(user?.lang ?? c.req.query("lang"));
  const t = COPY[lang === "nl" || lang === "fr" ? lang : "en"];
  const page = (body: string, status = 200) =>
    c.html(shell(lang, t.title, body), status as 200, { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
  if (!user || !userId || !MESSAGE_KINDS.includes(kind as never)) return page(`<h1>${t.bad}</h1>`, 400);
  if (!commit) {
    return page(
      `<h1>${t.title}</h1><p>${t.text}</p>\n<form method="post"><button type="submit">${t.one}</button></form>\n<form method="post" action="?all=1"><button type="submit">${t.all}</button></form>`,
    );
  }
  const all = c.req.query("all") === "1";
  const row = await db.query.notificationPrefs.findFirst({ where: eq(notificationPrefs.userId, userId) });
  const channels = JSON.stringify({ ...(JSON.parse(row?.channels ?? "{}") as object), [all ? "mail_all" : `mail_${kind}`]: false });
  await db
    .insert(notificationPrefs)
    .values({ userId, channels })
    .onConflictDoUpdate({ target: notificationPrefs.userId, set: { channels } });
  await trackNow(c.env, "notifications_off", { userId, props: { kind: all ? "all" : kind!, from: "mail" } });
  return page(`<h1>${t.done}</h1>`);
}

app.get("/:token", (c) => handle(c, false));
app.post("/:token", (c) => handle(c, true));

export default app;
