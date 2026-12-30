import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Wordmark } from "./Logo";
import { Avatar } from "./ui";
import { IconBell, IconHelp, IconLogout } from "./icons";
import { useAuth } from "../lib/auth";
import { usePoll } from "../lib/usePoll";
import { relativeTime } from "../lib/format";
import { notificationHref } from "../lib/notificationRoute";
import type { NotificationDTO } from "@shared/types";
import { api } from "../lib/api";
import { downloadMyData } from "../lib/export-data";
import { useLang } from "../lib/i18n";
import { localizeServerText } from "../lib/server-text";
import { useConfirm } from "./Confirm";
import { GuestSave } from "./GuestSave";

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLang();
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const location = useLocation();
  const [panel, setPanel] = useState<"none" | "bell" | "menu">("none");
  const wrapRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  const [save, setSave] = useState(false);
  const guest = !!user?.isGuest;

  const { data, refetch } = usePoll<{
    notifications: NotificationDTO[];
    unread: number;
  }>(user ? "/me/notifications" : null, 15000);

  // Close the open panel on outside click or Escape.
  useEffect(() => {
    if (panel === "none") return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setPanel("none");
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPanel("none");
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  const openBell = () => {
    setPanel(panel === "bell" ? "none" : "bell");
  };

  // Marks just this one notification read (not the whole list) and, when we
  // know exactly what it's about, takes the user straight there instead of
  // a generic page.
  const onNotificationClick = async (n: NotificationDTO) => {
    setPanel("none");
    const href = notificationHref(n);
    if (href) nav(href);
    if (!n.read) {
      await api("/me/notifications/read", { method: "POST", body: { ids: [n.id] } }).catch(
        () => {},
      );
      void refetch();
    }
  };

  return (
    <div className="flex min-h-full w-full flex-col bg-paper">
      <header
        ref={wrapRef}
        className="safe-t sticky top-0 z-40 border-b border-paper-line bg-paper/85 backdrop-blur"
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <NavLink
            to="/"
            aria-label={t("shell.home")}
            className="rounded-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <Wordmark />
          </NavLink>
          <div className="flex items-center gap-1">
            {guest ? (
              <button type="button" onClick={() => setSave(true)} className="min-h-[40px] rounded-full bg-lime-400 px-3 text-xs font-bold text-navy">
                {t("guest.saveOpen")}
              </button>
            ) : (
              <NavLink
                to="/help"
                aria-label={t("shell.help")}
                className="grid h-10 w-10 place-items-center rounded-full text-navy-500 transition hover:bg-navy/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <IconHelp />
              </NavLink>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={openBell}
                aria-label={
                  data?.unread
                    ? t("shell.notificationsUnread", { n: data.unread })
                    : t("shell.notifications")
                }
                aria-expanded={panel === "bell"}
                className="relative grid h-10 w-10 place-items-center rounded-full text-navy-500 transition hover:bg-navy/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <IconBell />
                {!!data?.unread && (
                  <span className="absolute right-1.5 top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white ring-2 ring-paper">
                    {data.unread > 9 ? "9+" : data.unread}
                  </span>
                )}
              </button>

              {panel === "bell" && (
                <div className="animate-float-up absolute right-0 top-full z-50 mt-2 w-[calc(100vw-2rem)] rounded-2xl border border-paper-line bg-paper-card p-3 shadow-lg sm:w-96">
                  <p className="eyebrow mb-2">{t("shell.notifications")}</p>
                  {data?.notifications.length ? (
                    <ul className="-mx-2 max-h-72 space-y-1 overflow-auto">
                      {data.notifications.slice(0, 15).map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            onClick={() => onNotificationClick(n)}
                            className={`relative w-full rounded-xl px-2 py-2 text-left text-sm transition hover:bg-navy/5 ${
                              n.read ? "" : "bg-brand-500/5"
                            }`}
                          >
                            {!n.read && (
                              <span
                                className="absolute left-0.5 top-4 h-1.5 w-1.5 rounded-full bg-brand-500"
                                aria-hidden="true"
                              />
                            )}
                            <p className={`pl-2.5 font-semibold text-navy ${n.read ? "" : "pr-1"}`}>
                              {localizeServerText(n.title)}
                            </p>
                            {n.body && (
                              <p className="pl-2.5 text-navy-400">
                                {n.kind === "message" || n.kind === "support_reply"
                                  ? n.body
                                  : localizeServerText(n.body)}
                              </p>
                            )}
                            <p className="mt-0.5 pl-2.5 text-[11px] text-navy-400">
                              {relativeTime(n.createdAt)}
                            </p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-3 text-sm text-navy-400">
                      {t("shell.noNotifications")}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setPanel(panel === "menu" ? "none" : "menu")}
                aria-label={t("shell.accountMenu")}
                aria-expanded={panel === "menu"}
                className="rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <Avatar name={user?.displayName ?? "?"} url={user?.avatarUrl} size={36} />
              </button>

              {panel === "menu" && (
                <div className="animate-float-up absolute right-0 top-full z-50 mt-2 w-56 rounded-2xl border border-paper-line bg-paper-card p-2 text-sm shadow-lg">
                  {guest ? (
                    <>
                      <p className="px-3 py-2 text-xs font-bold text-navy-400">{user?.displayName} · {t("guest.badge")}</p>
                      <MenuLink to="/signup" onClick={() => setPanel("none")}>
                        {t("guest.makeAccount")}
                      </MenuLink>
                      <button
                        type="button"
                        className="block w-full rounded-xl px-3 py-2.5 text-left font-medium text-navy hover:bg-navy/5"
                        onClick={() => {
                          setPanel("none");
                          void downloadMyData();
                        }}
                      >
                        {t("guest.download")}
                      </button>
                      <button
                        type="button"
                        className="block w-full rounded-xl px-3 py-2.5 text-left font-medium text-navy hover:bg-navy/5"
                        onClick={async () => {
                          setPanel("none");
                          if (!(await confirm({ title: t("guest.deleteTitle"), message: t("guest.deleteBody"), confirmLabel: t("guest.deleteData"), tone: "danger" }))) return;
                          await api("/guest/delete", { method: "POST", body: {} }).catch(() => {});
                          window.location.assign("/");
                        }}
                      >
                        {t("guest.deleteData")}
                      </button>
                    </>
                  ) : (
                    <>
                      <MenuLink to="/points" onClick={() => setPanel("none")}>
                        {t("points.title")}
                      </MenuLink>
                      <MenuLink to="/settings" onClick={() => setPanel("none")}>
                        {t("shell.profileSettings")}
                      </MenuLink>
                    </>
                  )}
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left font-medium text-danger-600 hover:bg-danger-50"
                    onClick={async () => {
                      if (guest && !(await confirm({ title: t("guest.logoutTitle"), message: t("guest.logoutBody"), confirmLabel: t("shell.logout"), tone: "danger" }))) return;
                      await logout();
                      nav("/");
                    }}
                  >
                    <IconLogout size={18} /> {t("shell.logout")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 pb-24 pt-4 sm:px-6 lg:px-8">
        <div key={location.pathname} className="animate-float-up">
          {children}
        </div>
      </main>
      {save && guest && <GuestSave onClose={() => setSave(false)} />}
    </div>
  );
}

function MenuLink({
  to,
  onClick,
  children,
}: {
  to: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className="block rounded-xl px-3 py-2.5 font-medium text-navy hover:bg-navy/5"
    >
      {children}
    </NavLink>
  );
}
