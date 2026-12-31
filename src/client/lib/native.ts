/**
 * The VIBIN phone app shows this website inside it (repo vibin-mobile). These are the few things the app does for
 * the page: notifications and saving a file. In a normal browser `inApp()` is false and nothing here is used.
 */
type Bridge = { VibinApp?: unknown; ReactNativeWebView?: { postMessage: (m: string) => void } };

const bridge = () => window as unknown as Bridge;
export const inApp = () => typeof window !== "undefined" && !!bridge().VibinApp && !!bridge().ReactNativeWebView;

const post = (message: object) => bridge().ReactNativeWebView!.postMessage(JSON.stringify(message));

export function saveFileInApp(name: string, mime: string, content: string): void {
  post({ type: "file", name, mime, content });
}

export type AppPush = { state: "on" | "off" | "blocked" | "unsupported"; token?: string; platform?: "ios" | "android"; deviceName?: string };

/** Asks the app for its notification address; with `ask` the phone may show its permission question. */
export function appPush(ask: boolean): Promise<AppPush> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (answer: AppPush) => {
      window.removeEventListener("vibin-app", listen);
      clearTimeout(timer);
      resolve(answer);
    };
    const listen = (e: Event) => {
      const detail = (e as CustomEvent<AppPush & { id: string }>).detail;
      if (detail?.id === id) done(detail);
    };
    // long enough to answer the phone's permission question
    const timer = setTimeout(() => done({ state: "unsupported" }), 60_000);
    window.addEventListener("vibin-app", listen);
    post({ type: "push", id, ask });
  });
}
