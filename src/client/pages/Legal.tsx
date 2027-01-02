import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { IconArrowLeft } from "../components/icons";
import { useLang } from "../lib/i18n";
import { AccessDe, PrivacyDe, TermsDe } from "./legal/de";
import { AccessEn, PrivacyEn, TermsEn } from "./legal/en";
import { AccessFr, PrivacyFr, TermsFr } from "./legal/fr";
import { AccessNl, PrivacyNl, TermsNl } from "./legal/nl";

/**
 * The legal texts in the four languages of the coming-soon page. German exists here only (the app itself is EN/NL/FR), so these pages keep their own
 * choice; picking EN, NL or FR also sets the language of the rest of the app.
 */
const LANGS = {
  en: { name: "English", privacy: "Privacy", terms: "Terms", accessibility: "Accessibility", back: "Back", Privacy: PrivacyEn, Terms: TermsEn, Access: AccessEn },
  nl: { name: "Nederlands", privacy: "Privacy", terms: "Voorwaarden", accessibility: "Toegankelijkheid", back: "Terug", Privacy: PrivacyNl, Terms: TermsNl, Access: AccessNl },
  fr: { name: "Français", privacy: "Confidentialité", terms: "Conditions", accessibility: "Accessibilité", back: "Retour", Privacy: PrivacyFr, Terms: TermsFr, Access: AccessFr },
  de: { name: "Deutsch", privacy: "Datenschutz", terms: "Bedingungen", accessibility: "Barrierefreiheit", back: "Zurück", Privacy: PrivacyDe, Terms: TermsDe, Access: AccessDe },
} as const;
type LegalLang = keyof typeof LANGS;
const isLegalLang = (v: string | null): v is LegalLang => v !== null && v in LANGS;

export function Legal({ tab }: { tab: "privacy" | "terms" | "accessibility" }) {
  const { lang, setLang } = useLang();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  // The sign-up page and the coming-soon page link here with ?lang=…, so the text opens in the language the visitor was reading.
  const asked = params.get("lang");
  const [view, setView] = useState<LegalLang>(() => (isLegalLang(asked) ? asked : lang));
  const choose = (l: LegalLang) => {
    setView(l);
    if (l !== "de") setLang(l);
  };
  useEffect(() => {
    if (isLegalLang(asked)) choose(asked);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  // links like /terms#regels (the suspension mail) land on their section
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, view, tab]);

  // German is not an app language, so the page language would stay "en" while the text is German (screen readers would read it with the wrong voice)
  useEffect(() => {
    document.documentElement.lang = view;
    return () => {
      document.documentElement.lang = lang;
    };
  }, [view, lang]);

  const { Privacy, Terms, Access, back } = LANGS[view];
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link to="/" className="-ml-2 mb-6 inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-navy-500 hover:text-navy">
        <IconArrowLeft size={16} /> {back}
      </Link>

      <nav className="mb-3 inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-paper-line bg-paper-soft p-1 text-sm font-semibold" lang={view}>
        {(["privacy", "terms", "accessibility"] as const).map((k) => (
          <Link
            key={k}
            to={`/${k}`}
            aria-current={tab === k ? "page" : undefined}
            className={`rounded-xl px-4 py-2 transition-colors ${tab === k ? "bg-paper-card text-navy shadow-sm" : "text-navy-500 hover:text-navy"}`}
          >
            {LANGS[view][k]}
          </Link>
        ))}
      </nav>
      <div className="mb-8 flex flex-wrap gap-1 text-sm font-semibold" role="group" aria-label={{ en: "Language", nl: "Taal", fr: "Langue", de: "Sprache" }[view]}>
        {(Object.keys(LANGS) as LegalLang[]).map((l) => (
          <button
            key={l}
            type="button"
            lang={l}
            aria-pressed={view === l}
            onClick={() => choose(l)}
            className={`min-h-[36px] rounded-xl px-3 transition-colors ${view === l ? "bg-paper-soft text-navy" : "text-navy-500 hover:text-navy"}`}
          >
            {LANGS[l].name}
          </button>
        ))}
      </div>

      <article className="card p-6 sm:p-8" lang={view}>
        {tab === "privacy" ? <Privacy /> : tab === "terms" ? <Terms /> : <Access />}
      </article>
    </main>
  );
}
