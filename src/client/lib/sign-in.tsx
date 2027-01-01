/**
 * What the sign-in forms need: which ways of signing in are switched on (GET /api/auth/options) and the robot check
 * (Cloudflare Turnstile). The check shows nothing unless Cloudflare wants a tick, and only exists when the server has keys.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { getActiveLang } from "./i18n";

export interface AuthOptions {
  captcha: string | null;
  google: boolean;
  emailCode: boolean;
}
const OFF: AuthOptions = { captcha: null, google: false, emailCode: false };

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => string;
      getResponse: (id: string) => string | undefined;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

let cached: Promise<AuthOptions> | null = null;
export function loadAuthOptions(): Promise<AuthOptions> {
  cached ??= api<AuthOptions>("/auth/options")
    .then((o) => (o && typeof o === "object" && "google" in o ? o : OFF))
    .catch(() => {
      cached = null; // try again next time
      return OFF;
    });
  return cached;
}

export function useAuthOptions(): AuthOptions | null {
  const [options, setOptions] = useState<AuthOptions | null>(null);
  useEffect(() => {
    let on = true;
    void loadAuthOptions().then((o) => on && setOptions(o));
    return () => {
      on = false;
    };
  }, []);
  return options;
}

let script: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      script = null;
      s.remove();
      reject(new Error("robot check unavailable"));
    };
    document.head.appendChild(s);
  });
  return script;
}

/**
 * The robot check for one form. Put `box` in the form, send `await headers()` with the request and call `reset()` afterwards
 * (an answer works once). `action` must be the one the server expects for that form.
 */
export function useCaptcha(action: string) {
  const siteKey = useAuthOptions()?.captcha ?? null;
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const widget = useRef<string | null>(null);

  useEffect(() => {
    if (!el || !siteKey) return;
    let gone = false;
    loadTurnstile()
      .then(() => {
        if (gone || !window.turnstile) return;
        // "flexible" is at least 300 px wide: a narrower spot (small phones) gets the small square one
        widget.current = window.turnstile.render(el, { sitekey: siteKey, action, appearance: "interaction-only", size: el.clientWidth && el.clientWidth < 300 ? "compact" : "flexible", language: getActiveLang() });
      })
      .catch(() => {});
    return () => {
      gone = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [el, siteKey, action]);

  const headers = useCallback(async (): Promise<Record<string, string>> => {
    if (!(await loadAuthOptions()).captcha) return {};
    // the answer may still be on its way: wait a little before giving up (the server then asks to try again)
    for (let i = 0; i < 48; i++) {
      const token = widget.current ? window.turnstile?.getResponse(widget.current) : undefined;
      if (token) return { "x-vibin-captcha": token };
      await new Promise((r) => setTimeout(r, 250));
    }
    return {};
  }, []);

  const reset = useCallback(() => {
    if (widget.current) window.turnstile?.reset(widget.current);
  }, []);

  return { box: siteKey ? <div ref={setEl} /> : null, headers, reset };
}
