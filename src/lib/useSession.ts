"use client";

import { useCallback, useEffect, useState } from "react";

export interface SessionState {
  loading: boolean;
  authenticated: boolean;
  subject: string | null;
  expiresAt: number | null;
}

const INITIAL_STATE: SessionState = {
  loading: true,
  authenticated: false,
  subject: null,
  expiresAt: null,
};

export function useSession() {
  const [session, setSession] = useState<SessionState>(INITIAL_STATE);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      if (!res.ok) {
        setSession({
          loading: false,
          authenticated: false,
          subject: null,
          expiresAt: null,
        });
        return null;
      }

      const data = await res.json();
      const next: SessionState = {
        loading: false,
        authenticated: Boolean(data?.authenticated),
        subject: typeof data?.subject === "string" ? data.subject : null,
        expiresAt: typeof data?.expiresAt === "number" ? data.expiresAt : null,
      };
      setSession(next);
      return next;
    } catch {
      setSession({
        loading: false,
        authenticated: false,
        subject: null,
        expiresAt: null,
      });
      return null;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch("/api/session", {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });
    } finally {
      setSession({
        loading: false,
        authenticated: false,
        subject: null,
        expiresAt: null,
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await refresh();
      if (!active) return;
    })();
    return () => {
      active = false;
    };
  }, [refresh]);

  return { ...session, refresh, logout };
}
