/**
 * A guest (invite link + first name) may only: look at the groups they joined, swipe, vote on a date, see the plan, read
 * their own notifications and manage their own guest data. Everything else under the signed-in API is refused — deny by
 * default, so a new route is closed to guests until it is listed here. (Membership of the group is still checked per route.)
 */
import type { MiddlewareHandler } from "hono";
import type { Env, Vars } from "../env";
import { AppError } from "../lib/errors";

type Ctx = { Bindings: Env; Variables: Vars };

const ID = "[A-Za-z0-9_-]+";
const ALLOWED: [string, RegExp][] = (
  [
    ["GET", `/groups`],
    ["GET", `/groups/${ID}`],
    ["GET", `/groups/${ID}/swipe`],
    ["POST", `/groups/${ID}/swipe`],
    ["POST", `/groups/${ID}/swipe/(extend|undo)`],
    ["GET", `/groups/${ID}/date-match`],
    ["POST", `/groups/${ID}/date-match/vote`],
    ["GET", `/groups/${ID}/(matches|plans|near)`],
    ["POST", `/groups/${ID}/leave`],
    // their own wishes when everyone chooses (place lookup included) and how far things are
    ["PUT", `/groups/${ID}/wishes`],
    ["GET", `/groups/${ID}/distances/${ID}`],
    // the profiles of the group's members
    ["GET", `/groups/${ID}/members/${ID}`],
    // splitting costs: add what they paid, note what was paid back, and say where they want to be paid
    ["(GET|POST)", `/groups/${ID}/expenses`],
    ["DELETE", `/groups/${ID}/expenses/${ID}`],
    ["POST", `/groups/${ID}/payments`],
    ["DELETE", `/groups/${ID}/payments/${ID}`],
    ["(GET|PUT|DELETE)", `/me/payout`],
    ["GET", `/geo/resolve`],
    ["GET", `/plans/${ID}`],
    ["GET", `/plans/${ID}/calendar\\.ics`],
    // on the plan page: the group's deal and code, "we went", who books and drives, the weather and the rainy-day choice
    ["GET", `/plans/${ID}/(extras|weather)`],
    ["POST", `/plans/${ID}/deals/${ID}/code`],
    ["(PUT|DELETE)", `/plans/${ID}/roles/(book|drive|ride)`],
    ["GET", `/plans/${ID}/dayout`],
    ["(PUT|DELETE)", `/plans/${ID}/dayout/${ID}`],
    ["PUT", `/plans/${ID}/(booked|swap-choice)`],
    ["GET", `/groups/${ID}/date-weather`],
    ["GET", `/deals/active`],
    ["GET", `/activities/${ID}(/rating)?`],
    ["GET", `/groups/${ID}/reviews`],
    ["POST", `/plans/${ID}/review`],
    ["POST", `/reports`],
    ["POST", `/events`],
    ["GET", `/me`],
    ["GET", `/me/(notifications|notification-prefs|export|push-key)`],
    ["(POST|DELETE)", `/me/web-push`],
    ["PUT", `/me/notification-prefs`],
    ["POST", `/me/notifications/read`],
    ["(GET|POST)", `/guest(/(link|email|delete))?`],
  ] as [string, string][]
).map(([m, p]) => [m, new RegExp(`^/api${p}/?$`)]);

export function guestMayUse(method: string, path: string): boolean {
  return ALLOWED.some(([m, re]) => new RegExp(`^${m}$`).test(method) && re.test(path));
}

export const guestGate: MiddlewareHandler<Ctx> = async (c, next) => {
  if (c.get("isGuest") && !guestMayUse(c.req.method === "HEAD" ? "GET" : c.req.method, new URL(c.req.url).pathname)) {
    throw new AppError(403, "guest_not_allowed", "Make an account to do this.");
  }
  await next();
};
