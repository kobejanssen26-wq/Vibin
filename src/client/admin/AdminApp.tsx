import { Suspense, lazy, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { AdminAuthProvider, useAdminAuth, useCan } from "./auth";
import { AdminLangProvider, t } from "./i18n";
import { AuthScreens } from "./AuthScreens";
import { Shell } from "./Shell";
import { Loading } from "./ui";
import { Dashboard } from "./pages/Dashboard";
import { Users } from "./pages/Users";
import { UserDetail } from "./pages/UserDetail";
import { Groups } from "./pages/Groups";
import { Guests } from "./pages/Guests";
import { Reviews } from "./pages/Reviews";
import { GroupDetail } from "./pages/GroupDetail";
import { Activities } from "./pages/Activities";
import { ActivityDetail } from "./pages/ActivityDetail";
import { DataQuality } from "./pages/DataQuality";
import { Categories } from "./pages/Categories";
import { Events } from "./pages/Events";
import { Providers } from "./pages/Providers";
import { Outreach } from "./pages/Outreach";
import { Quality } from "./pages/Quality";
import { SwipeManager } from "./pages/SwipeManager";
import { ProviderDetail } from "./pages/ProviderDetail";
import { Analytics } from "./pages/Analytics";
import { Funnel } from "./pages/Funnel";
import { Signups } from "./pages/Signups";
import { Errors } from "./pages/Errors";
import { System } from "./pages/System";
import { AuditLog } from "./pages/AuditLog";
import { Sessions } from "./pages/Sessions";
import { Flags } from "./pages/Flags";
import { Settings } from "./pages/Settings";
import { Vault } from "./pages/Vault";
import { Reports } from "./pages/Reports";
import { ReportDetail } from "./pages/ReportDetail";
import { Support } from "./pages/Support";
import { SupportTicket } from "./pages/SupportTicket";
import { Team } from "./pages/Team";
import { TeamLog } from "./pages/TeamLog";
import { Home } from "./pages/Home";
import { FileAccess } from "./pages/FileAccess";
import { SystemInfo } from "./pages/SystemInfo";
import { Storage } from "./pages/Storage";
import { Database } from "./pages/Database";
import { DevDatabase } from "./pages/DevDatabase";
import { DevCode } from "./pages/DevCode";
import { DevLive } from "./pages/DevLive";
import { Partners } from "./pages/Partners";
import { Deals } from "./pages/Deals";
import { PartnerDetail } from "./pages/PartnerDetail";
import { ContractDetail, ContractEdit, ContractNew, Contracts } from "./pages/ContractPages";
import { Finance } from "./pages/Finance";
import { Backups } from "./pages/Backups";
import { AcceptInvite } from "./pages/AcceptInvite";

// The editor (CodeMirror) is a big chunk: only fetched when the File Manager is opened.
const FileManager = lazy(() => import("./pages/FileManager").then((m) => ({ default: m.FileManager })));

/** UI guard only: hides pages a developer has no permission for. The API enforces the same on every call. */
function Guard({ need, children }: { need: string; children: ReactNode }) {
  const can = useCan();
  if (can(need)) return <>{children}</>;
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
      <p className="text-sm font-semibold text-slate-700">{t("No access")}</p>
      <p className="mt-1 text-xs text-slate-500">{t("This area is not part of your permissions.")}</p>
    </div>
  );
}

/** Placeholder for sections that land in a later phase. Keeps the nav honest. */
function Soon({ title }: { title: string }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      <p className="mt-1 text-xs text-slate-500">
        {t("This section is being built. The backend and access control are already in place.")}
      </p>
    </div>
  );
}

function AdminRoutes() {
  const { stage, user } = useAdminAuth();

  if (stage === "loading") {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-100">
        <Loading label={t("Checking access…")} />
      </div>
    );
  }
  if (stage !== "ready") return <AuthScreens stage={stage} />;

  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/dashboard" element={<Guard need="owner"><Dashboard /></Guard>} />
        <Route path="/users" element={<Guard need="owner"><Users /></Guard>} />
        <Route path="/users/:id" element={<Guard need="owner"><UserDetail /></Guard>} />
        <Route path="/groups" element={<Guard need="owner"><Groups /></Guard>} />
        <Route path="/guests" element={<Guard need="owner"><Guests /></Guard>} />
        <Route path="/reviews" element={<Guard need="owner"><Reviews /></Guard>} />
        <Route path="/groups/:id" element={<Guard need="owner"><GroupDetail /></Guard>} />
        <Route path="/activities" element={<Guard need="catalogue"><Activities /></Guard>} />
        <Route path="/activities/:id" element={<Guard need="catalogue"><ActivityDetail /></Guard>} />
        <Route path="/data-quality" element={<Guard need="catalogue"><DataQuality /></Guard>} />
        <Route path="/categories" element={<Guard need="catalogue"><Categories /></Guard>} />
        <Route path="/events" element={<Guard need="events"><Events /></Guard>} />
        <Route path="/providers" element={<Guard need="owner"><Providers /></Guard>} />
        <Route path="/outreach" element={<Guard need="owner"><Outreach /></Guard>} />
        <Route path="/quality" element={<Guard need="owner"><Quality /></Guard>} />
        <Route path="/swipe" element={<Guard need="owner"><SwipeManager /></Guard>} />
        <Route path="/providers/:id" element={<Guard need="owner"><ProviderDetail /></Guard>} />
        <Route path="/analytics" element={<Guard need="owner"><Analytics /></Guard>} />
        <Route path="/funnel" element={<Guard need="owner"><Funnel /></Guard>} />
        <Route path="/signups" element={<Guard need="owner"><Signups /></Guard>} />
        <Route path="/errors" element={<Guard need="owner"><Errors /></Guard>} />
        <Route path="/system" element={<Guard need="owner"><System /></Guard>} />
        <Route path="/flags" element={<Guard need="owner"><Flags /></Guard>} />
        <Route path="/audit" element={<Guard need="owner"><AuditLog /></Guard>} />
        <Route path="/sessions" element={<Sessions />} />
        <Route path="/vault" element={<Guard need="owner"><Vault /></Guard>} />
        <Route path="/reports" element={<Guard need="support"><Reports /></Guard>} />
        <Route path="/reports/:id" element={<Guard need="support"><ReportDetail /></Guard>} />
        <Route path="/support" element={<Guard need="support"><Support /></Guard>} />
        <Route path="/support/:id" element={<Guard need="support"><SupportTicket /></Guard>} />
        <Route path="/settings" element={<Guard need="owner"><Settings /></Guard>} />
        <Route path="/team" element={<Guard need="team.manage"><Team /></Guard>} />
        <Route path="/team-activity" element={<Guard need="owner"><TeamLog /></Guard>} />
        <Route
          path="/files"
          element={
            <Guard need="files.read">
              <Suspense fallback={<Loading label={t("Loading File Manager…")} />}>
                <FileManager />
              </Suspense>
            </Guard>
          }
        />
        <Route
          path="/documents"
          element={
            <Guard need="documents.read">
              <Suspense fallback={<Loading label={t("Loading documents…")} />}>
                <FileManager mode="documents" />
              </Suspense>
            </Guard>
          }
        />
        <Route path="/partners" element={<Guard need="partners.read"><Partners /></Guard>} />
        <Route path="/partners/:id" element={<Guard need="partners.read"><PartnerDetail /></Guard>} />
        <Route path="/partners/:id/contracts/new" element={<Guard need="contracts.write"><ContractNew /></Guard>} />
        <Route path="/contracts" element={<Guard need="contracts.read"><Contracts /></Guard>} />
        <Route path="/contracts/:id" element={<Guard need="contracts.read"><ContractDetail /></Guard>} />
        <Route path="/contracts/:id/edit" element={<Guard need="contracts.write"><ContractEdit /></Guard>} />
        <Route path="/finance" element={<Guard need="finance.read"><Finance /></Guard>} />
        <Route path="/deals" element={<Guard need="partners.read"><Deals /></Guard>} />
        <Route path="/backups" element={<Guard need="owner"><Backups /></Guard>} />
        <Route path="/database" element={<Guard need="owner"><Database /></Guard>} />
        <Route path="/developer/database" element={<Guard need="owner"><DevDatabase /></Guard>} />
        <Route path="/developer/code" element={<Guard need="owner"><DevCode /></Guard>} />
        <Route path="/developer/live" element={<Guard need="owner"><DevLive /></Guard>} />
        <Route path="/storage" element={<Guard need="storage.read"><Storage /></Guard>} />
        <Route path="/system-info" element={<Guard need="owner"><SystemInfo /></Guard>} />
        <Route path="/file-access" element={<Guard need="owner"><FileAccess /></Guard>} />
        <Route path="*" element={<Soon title={t("Not found")} />} />
      </Routes>
    </Shell>
  );
}

export function AdminApp() {
  return (
    <AdminLangProvider>
      <AdminAuthProvider>
        <Routes>
          {/* Public (token-protected) landing page of a developer invitation link. */}
          <Route path="/invite" element={<AcceptInvite />} />
          <Route path="/invite/:token" element={<AcceptInvite />} />
          <Route path="*" element={<AdminRoutes />} />
        </Routes>
      </AdminAuthProvider>
    </AdminLangProvider>
  );
}
