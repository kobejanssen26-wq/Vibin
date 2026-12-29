import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { NL } from "./i18n-nl";

/**
 * The admin's languages. The screens are WRITTEN in English: `t("Sign-ups")` returns the English text itself, or the translation when another
 * language is chosen and has one. A text without a translation shows in English (never blank, never a raw key), so a screen that is not translated
 * yet is simply English. The choice is kept in this browser (localStorage), is made in the sidebar, and a change remounts the screens.
 *
 * `t` is a plain function (no hook): it reads the language that is active right now. Placeholders are written {name}.
 */
export const ADMIN_LANGS = [
  { code: "en", label: "English" },
  { code: "nl", label: "Nederlands" },
] as const;
export type AdminLang = (typeof ADMIN_LANGS)[number]["code"];

/**
 * What a person gets who never chose. The screens are written in English, but several older pages are still only in Dutch (they have no
 * English text yet); until every page is converted this stays Dutch so that nobody sees a mix. Flip it to "en" when they are done.
 */
export const DEFAULT_ADMIN_LANG: AdminLang = "nl";
const STORAGE_KEY = "vibin.admin.lang";

const DICTIONARIES: Record<AdminLang, Record<string, string>> = { en: {}, nl: NL };

function readSaved(): AdminLang {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && ADMIN_LANGS.some((l) => l.code === v)) return v as AdminLang;
  } catch {
    /* storage blocked: the default is fine */
  }
  return DEFAULT_ADMIN_LANG;
}

let active: AdminLang = typeof localStorage === "undefined" ? DEFAULT_ADMIN_LANG : readSaved();

export const activeAdminLang = (): AdminLang => active;

/** The text in the active language: `t("Sign out")`, `t("{n} people", { n: 5 })`. */
export function t(en: string, vars?: Record<string, string | number>): string {
  const text = DICTIONARIES[active]?.[en] ?? en;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

/** For text that does not exist in the dictionary yet, or that comes from the server: try the dictionary, else the text as it is. */
export const tr = (text: string): string => DICTIONARIES[active]?.[text] ?? text;

const Ctx = createContext<{ lang: AdminLang; setLang: (l: AdminLang) => void }>({ lang: DEFAULT_ADMIN_LANG, setLang: () => {} });

export function AdminLangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AdminLang>(() => active);
  const value = useMemo(
    () => ({
      lang,
      setLang: (l: AdminLang) => {
        active = l;
        try {
          localStorage.setItem(STORAGE_KEY, l);
        } catch {
          /* a per-browser convenience only */
        }
        document.documentElement.lang = l;
        setLangState(l);
      },
    }),
    [lang],
  );
  // a new language remounts everything below, so every t() call is evaluated again
  return (
    <Ctx.Provider value={value}>
      <Fragment key={lang}>{children}</Fragment>
    </Ctx.Provider>
  );
}

export const useAdminLang = () => useContext(Ctx);
