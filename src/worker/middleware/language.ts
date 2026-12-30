/** The language someone uses the site in, kept for the messages we send them. */
import type { MiddlewareHandler } from "hono";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import type { Env, Vars } from "../env";
import { createDb } from "../db/client";
import { users } from "../db/schema";

type Ctx = { Bindings: Env; Variables: Vars };

export const rememberLanguage: MiddlewareHandler<Ctx> = async (c, next) => {
  await next();
  const lang = c.req.header("x-vibin-lang");
  const userId = c.get("userId");
  // writes only, so reading pages costs nothing extra
  if (!userId || c.req.method === "GET" || (lang !== "nl" && lang !== "en" && lang !== "fr")) return;
  await createDb(c.env)
    .update(users)
    .set({ lang })
    .where(and(eq(users.id, userId), or(isNull(users.lang), ne(users.lang, lang))));
};
