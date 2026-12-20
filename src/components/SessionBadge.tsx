"use client";

import { useRouter } from "next/navigation";
import { useSession } from "@/lib/useSession";

export function SessionBadge() {
  const router = useRouter();
  const { loading, authenticated, subject, expiresAt, logout } = useSession();

  if (loading) {
    return (
      <span className="text-xs text-neutral-400">Checking session…</span>
    );
  }

  if (!authenticated) {
    return null;
  }

  const expiryLabel =
    typeof expiresAt === "number"
      ? new Date(expiresAt * 1000).toLocaleTimeString()
      : null;

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
    router.refresh();
  };

  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-emerald-300">
        {subject ?? "operator"}
        {expiryLabel ? ` · exp ${expiryLabel}` : ""}
      </span>
      <button
        type="button"
        onClick={handleLogout}
        className="rounded border border-neutral-700 px-2.5 py-1 text-neutral-200 hover:border-neutral-500"
      >
        Sign out
      </button>
    </div>
  );
}
