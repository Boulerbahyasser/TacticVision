"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User } from "@/types/api";
import { api, ApiError, UNAUTHORIZED_EVENT } from "@/lib/api";

/**
 * Who is signed in. Authentication is a Bearer JWT kept by the client (see lib/auth-token.ts):
 * on start we check it with `/api/auth/me` and fetch the media token for <video>/<img> URLs.
 *
 * - loading:   first check in flight
 * - signed-in: `user` is set
 * - signed-out: no (valid) session
 * - offline:   the API could not be reached, so we cannot tell
 */
export type AuthStatus = "loading" | "signed-in" | "signed-out" | "offline";

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  refresh: () => Promise<void>;
  setUser: (user: User) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  const refresh = useCallback(async () => {
    if (!api.hasSession()) {
      setUserState(null);
      setStatus("signed-out");
      return;
    }
    try {
      const me = await api.me();
      await api.refreshMediaToken();
      setUserState(me);
      setStatus("signed-in");
    } catch (e) {
      setUserState(null);
      setStatus(e instanceof ApiError && e.status === 401 ? "signed-out" : "offline");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial session check; state is set asynchronously
    void refresh();
    const onUnauthorized = () => {
      setUserState(null);
      setStatus("signed-out");
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [refresh]);

  const setUser = useCallback((u: User) => {
    setUserState(u);
    setStatus("signed-in");
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUserState(null);
      setStatus("signed-out");
    }
  }, []);

  const value = useMemo(() => ({ status, user, refresh, setUser, logout }), [status, user, refresh, setUser, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>.");
  return ctx;
}

/** Only same-site relative paths are accepted as a post-login destination (no open redirects). */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
