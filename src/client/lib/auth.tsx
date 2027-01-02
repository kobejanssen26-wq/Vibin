import { forgetAppPush } from "./push";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, setUnauthorizedHandler } from "./api";
import type { Me } from "@shared/types";

interface AuthState {
  user: Me | null;
  loading: boolean;
  signup: (input: {
    email: string;
    password: string;
    displayName: string;
    /** the "I am at least 13 and accept the terms" box (the server keeps when, and which version) */
    acceptedTerms: boolean;
  }, headers?: Record<string, string>) => Promise<void>;
  /** Signed in: null. With two-step verification on, the ticket for the second step. */
  login: (input: { email: string; password: string }, headers?: Record<string, string>) => Promise<{ ticket: string } | null>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: Me) => void;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const { user } = await api<{ user: Me | null }>("/auth/session");
      setUser(user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A 401 on any authed request (expired / revoked session) drops the user, so
  // protected routes redirect to /login instead of getting stuck on an error.
  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    return () => setUnauthorizedHandler(null);
  }, []);

  const signup: AuthState["signup"] = async (input, headers) => {
    const { user } = await api<{ user: Me }>("/auth/signup", {
      method: "POST",
      body: input,
      headers,
    });
    setUser(user);
  };

  const login: AuthState["login"] = async (input, headers) => {
    const r = await api<{ user?: Me; twoStep?: boolean; ticket?: string }>("/auth/login", {
      method: "POST",
      body: input,
      headers,
    });
    if (r.twoStep) return { ticket: r.ticket! };
    setUser(r.user!);
    return null;
  };

  const logout: AuthState["logout"] = async () => {
    await forgetAppPush();
    await api("/auth/logout", { method: "POST" });
    setUser(null);
  };

  return (
    <Ctx.Provider
      value={{ user, loading, signup, login, logout, refresh, setUser }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
