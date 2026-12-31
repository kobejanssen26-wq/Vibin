/** Notifications: Web Push in a browser, the phone's own notifications inside the VIBIN app. */
import { api } from "./api";
import { appPush, inApp } from "./native";

export type PushState = "unsupported" | "ios-install" | "off" | "on" | "blocked";

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// inside the app: whether the person switched notifications on for this phone
const APP_PUSH_KEY = "vibin.appPush";

async function enableAppPush(ask: boolean): Promise<PushState> {
  const r = await appPush(ask);
  if (r.state !== "on" || !r.token) return r.state === "on" ? "unsupported" : r.state;
  await api("/me/push-tokens", { method: "POST", body: { token: r.token, platform: r.platform, deviceName: r.deviceName } });
  localStorage.setItem(APP_PUSH_KEY, "on");
  return "on";
}

async function disableAppPush(): Promise<PushState> {
  if (localStorage.getItem(APP_PUSH_KEY) !== "on") return "off";
  const { token } = await appPush(false);
  if (token) await api("/me/push-tokens", { method: "DELETE", body: { token } }).catch(() => {});
  localStorage.removeItem(APP_PUSH_KEY);
  return "off";
}

/** Signing out in the app: this phone must stop getting that account's messages. */
export async function forgetAppPush(): Promise<void> {
  if (inApp()) await disableAppPush().catch(() => {});
}

export async function pushState(): Promise<PushState> {
  if (inApp()) return localStorage.getItem(APP_PUSH_KEY) === "on" ? enableAppPush(false) : "off";
  // an iPhone only offers web push to a site that was put on the home screen
  if (isIos() && !installed()) return "ios-install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export async function enablePush(): Promise<PushState> {
  if (inApp()) return enableAppPush(true);
  if (!supported()) return "unsupported";
  if ((await Notification.requestPermission()) !== "granted") return "blocked";
  const { publicKey } = await api<{ publicKey: string | null }>("/me/push-key");
  if (!publicKey) return "unsupported";
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
  const json = sub.toJSON();
  await api("/me/web-push", { method: "POST", body: { endpoint: json.endpoint, keys: json.keys } });
  return "on";
}

export async function disablePush(): Promise<PushState> {
  if (inApp()) return disableAppPush();
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api("/me/web-push", { method: "DELETE", body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  }
  return "off";
}
