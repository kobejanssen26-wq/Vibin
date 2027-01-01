import { createContext, Fragment, useContext, useMemo, useState, type ReactNode } from "react";
import { NL } from "./i18n-nl";
import { NL_PAGES } from "./i18n-nl/index";
import { SERVER_EN } from "./i18n-server-en";

/**
 * The admin's languages. The screens are WRITTEN in English: `t("Sign-ups")` returns the English text itself, or the translation when another
 * language is chosen and has one. A text without a translation shows in English (never blank, never a raw key), so a screen that is not translated
 * yet is simply English. The choice is kept in this browser (localStorage), is made in the sidebar, and a change remounts the screens.
 *
 * `t` is a plain function (no hook): it reads the language that is active right now. Placeholders are written {name}.
 * Many screens keep texts in constants at the top of a file (a label per status, say), which are evaluated once when the page loads. So a change of
 * language reloads the page instead of only re-rendering it: then every text, in a constant or not, is in the language that was chosen.
 */
export const ADMIN_LANGS = [
  { code: "en", label: "English" },
  { code: "nl", label: "Nederlands" },
] as const;
export type AdminLang = (typeof ADMIN_LANGS)[number]["code"];

/** What a person gets who never chose: English. (Dutch is one choice away in the sidebar and is kept in this browser.) */
export const DEFAULT_ADMIN_LANG: AdminLang = "en";
const STORAGE_KEY = "vibin.admin.lang";

const DICTIONARIES: Record<AdminLang, Record<string, string>> = { en: {}, nl: { ...NL, ...NL_PAGES } };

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

/**
 * For text that comes from the server (which writes its messages and descriptions in Dutch): in English the screen translates it with SERVER_EN,
 * exact or by pattern ("... {name} ..." stands for the part that changes); in Dutch it is shown as it is. Text that has no translation shows as it is.
 */
/** A value from the data shown as a word ("needs_review" -> "needs review"), in the language of the admin. */
export const word = (value: unknown): string => {
  if (value == null || value === "") return "";
  const pretty = String(value).replace(/_/g, " ");
  // the words of the data have their own "word:" lines, so a status "open" never clashes with the verb "open"
  return DICTIONARIES[active]?.["word:" + pretty] ?? tr(pretty);
};

/** The locale for dates and numbers: Belgian Dutch in Dutch, British English in English. */
export const adminLocale = (): string => (active === "nl" ? "nl-BE" : "en-GB");

export const tr = (text: string): string => {
  const hit = DICTIONARIES[active]?.[text];
  if (hit !== undefined) return hit;
  return active === "en" ? serverEnglish(text) : text;
};

interface ServerPattern { re: RegExp; names: string[]; en: string; size: number }
let serverPatterns: ServerPattern[] | null = null;
function serverEnglish(text: string): string {
  const exact = SERVER_EN[text];
  if (exact !== undefined) return exact;
  serverPatterns ??= Object.entries(SERVER_EN)
    .filter(([nl]) => /\{\w+\}/.test(nl))
    .map(([nl, en]): ServerPattern => {
      const names: string[] = [];
      const source = nl.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, (_m, k: string) => (names.push(k), "(.*?)"));
      return { re: new RegExp(`^${source}$`, "s"), names, en, size: nl.length };
    })
    .sort((a, b) => b.size - a.size);
  for (const p of serverPatterns) {
    const m = p.re.exec(text);
    if (m) return p.en.replace(/\{(\w+)\}/g, (_x, k: string) => { const i = p.names.indexOf(k); if (i < 0) return ""; const part = m[i + 1] ?? ""; return k === "label" || k === "active" || k === "reason" ? (SERVER_EN[part] ?? part) : part; });
  }
  return text;
}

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
        // see the note at the top: constants evaluated at load need a fresh load to follow the language
        if (typeof window !== "undefined" && window.location) window.location.reload();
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
