import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { AppShell } from "./components/AppShell";
import { LoadingScreen } from "./components/ui";
import { LogoMark } from "./components/Logo";
import { useLang, type Key } from "./lib/i18n";

import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Signup } from "./pages/Signup";
import { ForgotPassword } from "./pages/ForgotPassword";
import { ResetPassword } from "./pages/ResetPassword";
import { VerifyEmail } from "./pages/VerifyEmail";
import { Dashboard } from "./pages/Dashboard";
import { CreateGroup } from "./pages/CreateGroup";
import { JoinGroup } from "./pages/JoinGroup";
import { GuestJoin } from "./pages/GuestJoin";
import { GuestResume } from "./pages/GuestResume";
import { GroupConfig } from "./pages/GroupConfig";
import { GroupHome } from "./pages/GroupHome";
import { Swipe } from "./pages/Swipe";
import { DateMatch } from "./pages/DateMatch";
import { PlanView } from "./pages/PlanView";
import { Points } from "./pages/Points";
import { Venue } from "./pages/Venue";
import { Profile } from "./pages/Profile";
import { Help } from "./pages/Help";
import { HelpTicket } from "./pages/HelpTicket";
import { Legal } from "./pages/Legal";
import { Contact } from "./pages/Contact";

// The Owner Command Center is a large, separate tree that normal users never
// load — split it into its own chunk.
const AdminApp = lazy(() =>
  import("./admin/AdminApp").then((m) => ({ default: m.AdminApp })),
);
// splitting costs brings a QR code library along: only loaded by who opens it
const Costs = lazy(() => import("./pages/Costs").then((m) => ({ default: m.Costs })));
import { NotFound } from "./pages/NotFound";

function Protected({ children, account }: { children: JSX.Element; account?: boolean }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user)
    return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  // pages that need a real account: a guest goes back to their groups
  if (account && user.isGuest) return <Navigate to="/app" replace />;
  return <AppShell>{children}</AppShell>;
}

/** An invite link: with an account the usual "join" screen, without one the first-name screen. */
function InviteRoute() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user || user.isGuest) return <GuestJoin />;
  return <AppShell><JoinGroup /></AppShell>;
}

function GuestOnly({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  // a guest may still sign up or sign in
  if (user && !user.isGuest) return <Navigate to="/app" replace />;
  return children;
}

/**
 * Full-screen maintenance notice for normal users. The Command Center
 * (/admin) stays reachable so the owner can turn it back off.
 */
function MaintenanceScreen({ message }: { message: string }) {
  return (
    <div className="grid min-h-full place-items-center bg-paper px-6 text-center">
      <div className="max-w-sm">
        <LogoMark className="mx-auto h-10 w-10" />
        <h1 className="mt-4 text-xl font-extrabold tracking-[-0.02em]">
          Back shortly
        </h1>
        <p className="mt-2 text-sm text-navy-400">
          {message || "VIBIN is briefly down for maintenance."}
        </p>
      </div>
    </div>
  );
}

/** What stays open while the site is switched off ("binnenkort" mode): the owner's area, and the two legal pages (the landing page's sign-up form links to the privacy statement). */
const OPEN_IN_MAINTENANCE = /^\/(admin|privacy\/?$|terms\/?$|accessibility\/?$|zaak\/?$)/;

/** One title per screen (WCAG 2.4.2); anything not listed keeps the default site title. */
const TITLE_RULES: [RegExp, Key][] = [
  [/^\/login$/, "title.login"],
  [/^\/signup$/, "title.signup"],
  [/^\/forgot-password$/, "title.forgot"],
  [/^\/reset-password$/, "title.reset"],
  [/^\/verify-email$/, "title.verify"],
  [/^\/privacy$/, "title.privacy"],
  [/^\/terms$/, "title.terms"],
  [/^\/accessibility$/, "title.accessibility"],
  [/^\/contact$/, "title.contact"],
  [/^\/app$/, "title.app"],
  [/^\/groups\/new$/, "title.groupNew"],
  [/^\/join\/[^/]+$/, "title.join"],
  [/^\/terug$/, "title.join"],
  [/^\/groups\/[^/]+$/, "title.group"],
  [/^\/groups\/[^/]+\/configure$/, "title.configure"],
  [/^\/groups\/[^/]+\/swipe$/, "title.swipe"],
  [/^\/groups\/[^/]+\/date$/, "title.date"],
  [/^\/(groups\/[^/]+|plans)\/(plan|[^/]+)$/, "title.plan"],
  [/^\/settings$/, "title.settings"],
  [/^\/points$/, "points.title"],
  [/^\/zaak$/, "venue.title"],
  [/^\/help(\/[^/]+)?$/, "title.help"],
];

export function App({ onReady }: { onReady?: () => void }) {
  const { loading } = useAuth();
  const { t } = useLang();
  const loc = useLocation();

  useEffect(() => {
    if (loc.pathname.startsWith("/admin")) return; // the Command Center sets its own context
    // "/privacy/" opens the same screen as "/privacy"
    const path = loc.pathname.replace(/\/+$/, "") || "/";
    const rule = TITLE_RULES.find(([re]) => re.test(path));
    // an address that matches no screen is the "nothing here" page and must not share the home page's title
    document.title = rule ? `${t(rule[1])} · VIBIN` : path === "/" ? t("meta.title") : `${t("notFound.title")} · VIBIN`;
    // every screen shares one HTML file, so the address search engines should remember follows the screen (it was always the home page)
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) {
      const href = new URL(path, canonical.href).href;
      canonical.href = href;
      document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.setAttribute("content", href);
    }
  }, [loc.pathname, t]);
  const [maint, setMaint] = useState<{ on: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (!loading) onReady?.();
  }, [loading, onReady]);

  useEffect(() => {
    let live = true;
    fetch("/api/status", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((d: { maintenance?: boolean; message?: string }) => {
        if (live) setMaint({ on: !!d.maintenance, message: d.message ?? "" });
      })
      .catch(() => {
        if (live) setMaint({ on: false, message: "" });
      });
    return () => {
      live = false;
    };
  }, [loc.pathname]);

  const blocked = !!maint?.on && !OPEN_IN_MAINTENANCE.test(loc.pathname);
  useEffect(() => {
    if (!blocked) return;
    // The server shows the real landing page at this address. A visit that stayed inside the app (the "back" link of a legal page) gets it with one full
    // load, at most once every 15 seconds, so a stale answer can never make a loop. If the load is skipped, the plain notice below is shown.
    try {
      const last = Number(sessionStorage.getItem("vibin-maint-reload") ?? "0");
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem("vibin-maint-reload", String(Date.now()));
        window.location.reload();
      }
    } catch {
      /* storage unavailable: show the notice */
    }
  }, [blocked]);

  if (blocked) {
    return <MaintenanceScreen message={maint?.message ?? ""} />;
  }

  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/privacy" element={<Legal tab="privacy" />} />
      <Route path="/terms" element={<Legal tab="terms" />} />
      <Route path="/accessibility" element={<Legal tab="accessibility" />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/zaak" element={<Venue />} />

      <Route path="/app" element={<Protected><Dashboard /></Protected>} />
      <Route path="/groups/new" element={<Protected account><CreateGroup /></Protected>} />
      <Route path="/join/:code" element={<InviteRoute />} />
      <Route path="/terug" element={<GuestResume />} />
      <Route path="/groups/:id" element={<Protected><GroupHome /></Protected>} />
      <Route path="/groups/:id/configure" element={<Protected account><GroupConfig /></Protected>} />
      <Route path="/groups/:id/swipe" element={<Protected><Swipe /></Protected>} />
      <Route path="/groups/:id/date" element={<Protected><DateMatch /></Protected>} />
      <Route path="/groups/:id/plan" element={<Protected><PlanView /></Protected>} />
      <Route path="/groups/:id/costs" element={<Protected><Suspense fallback={<LoadingScreen />}><Costs /></Suspense></Protected>} />
      <Route path="/plans/:planId" element={<Protected><PlanView /></Protected>} />
      <Route path="/settings" element={<Protected account><Profile /></Protected>} />
      <Route path="/points" element={<Protected account><Points /></Protected>} />
      <Route path="/help" element={<Protected account><Help /></Protected>} />
      <Route path="/help/:id" element={<Protected account><HelpTicket /></Protected>} />

      {/* Owner Command Center — its own auth (admin session + MFA), never the
          normal-user gate. Server-side authorization is enforced independently
          on every /api/admin/cc request. */}
      <Route
        path="/admin/*"
        element={
          <Suspense fallback={<LoadingScreen />}>
            <AdminApp />
          </Suspense>
        }
      />

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
