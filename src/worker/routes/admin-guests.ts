/**
 * Command Center: guests and where people come from, over all groups (owner only: not in the permission map).
 *   GET /guest-stats           the numbers
 *   GET /guest-stats/export    the same as CSV (set = summary | groups | members), opens in Excel
 */
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { audit } from "../lib/audit";
import { CSV_BOM, toCsvLine } from "../lib/csv";
import { CHANNELS, groupRows, memberStats, overview, swipeTotal } from "../lib/group-stats";

type Ctx = { Bindings: Env; Variables: Vars };
const app = new Hono<Ctx>();

app.get("/guest-stats", async (c) => c.json(await overview(c.env)));

const day = (s: number | null) => (s ? new Date(s * 1000).toISOString().replace("T", " ").slice(0, 16) : "");

app.get("/guest-stats/export", async (c) => {
  const set = c.req.query("set") === "members" ? "members" : c.req.query("set") === "groups" ? "groups" : "summary";
  const lines: string[] = [];
  if (set === "summary") {
    const o = await overview(c.env);
    lines.push(toCsvLine(["onderdeel", "wat", "aantal"]));
    for (const ch of CHANNELS) {
      lines.push(toCsvLine(["binnengekomen via", ch, o.channels.joined[ch]]));
      lines.push(toCsvLine(["gebruikt nu", ch, o.channels.current[ch]]));
      lines.push(toCsvLine(["swipes via", ch, o.channels.swipes[ch]]));
    }
    for (const [k, v] of Object.entries(o.funnel)) lines.push(toCsvLine(["afhaken", k, v]));
    for (const [k, v] of Object.entries(o.averageSwipes)) lines.push(toCsvLine(["gemiddeld aantal swipes", k, v]));
    for (const [k, v] of Object.entries(o.withGuests)) lines.push(toCsvLine(["groepen met gasten", k, v]));
    for (const [k, v] of Object.entries(o.withoutGuests)) lines.push(toCsvLine(["groepen zonder gasten", k, v]));
    const extra = await c.env.DB.prepare(
      "SELECT name, COUNT(*) AS n FROM analytics_events WHERE name IN ('near_match','ok_after_all','deadline_passed','reminder_whatsapp','notifications_off') GROUP BY name",
    ).all<{ name: string; n: number }>();
    for (const r of extra.results) lines.push(toCsvLine(["gebeurtenissen", r.name, r.n]));
  } else if (set === "groups") {
    lines.push(toCsvLine(["groep", "status", "gemaakt", "leden", "gasten", "tellen_mee", "swipes", "matches", "plannen"]));
    for (const g of await groupRows(c.env, await memberStats(c.env, null))) {
      lines.push(toCsvLine([g.groupId, g.status, day(g.createdAt), g.members, g.guests, g.counting, g.swipes, g.matches, g.plans]));
    }
  } else {
    lines.push(
      toCsvLine(["groep", "lid", "status", "binnen_via", "gebruikt_nu", "erbij_sinds", "eerste_swipe", "laatst_actief", "swipes", "swipes_gastlink", "swipes_website", "swipes_app", "datumstemmen", "telt_mee", "ronde_klaar", "account_gemaakt", "account_via", "meldingen_in_app", "herinneringen_verstuurd", "mails_en_push_verstuurd"]),
    );
    for (const m of await memberStats(c.env, null)) {
      lines.push(
        toCsvLine([m.groupId, m.userId, m.status, m.joinedVia, m.lastVia, day(m.joinedAt), day(m.firstSwipeAt), day(m.lastActiveAt), swipeTotal(m), m.swipes.guest, m.swipes.web, m.swipes.app, m.dateVotes, m.counts ? "ja" : "nee", day(m.doneAt), day(m.convertedAt), m.convertedVia ?? "", m.notifications, m.reminders, m.messagesSent]),
      );
    }
  }
  await audit(c, { action: "guest_stats.export", targetType: "analytics", meta: { set, rows: lines.length - 1 } });
  return new Response(CSV_BOM + lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="vibin-gasten-${set}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});

export default app;
