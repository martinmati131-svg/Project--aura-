"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface CommandResult {
  ok?: boolean;
  ack?: string;
  error?: string;
}

export function CommandConsole() {
  const router = useRouter();
  const [direction, setDirection] = useState<"fwd" | "rev">("fwd");
  const [steps, setSteps] = useState<number>(25);
  const [statusText, setStatusText] = useState<string>("Ready");
  const [busy, setBusy] = useState<boolean>(false);

  async function sendCommand(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        router.replace("/login?next=/dashboard");
        return;
      }

      const data = (await res.json().catch(() => ({}))) as CommandResult;
      if (!res.ok) {
        setStatusText(`Error (${res.status}): ${data.error || "Command rejected"}`);
      } else {
        setStatusText(data.ack || "OK");
      }
    } catch {
      setStatusText("Network error reaching /api/command");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/session", { method: "DELETE" }).catch(() => null);
    router.replace("/login?next=/dashboard");
    router.refresh();
  }

  return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-900 p-5 text-neutral-100 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Actuator & Safety Commands</h2>
          <p className="text-xs text-neutral-400">Authenticated via HttpOnly session cookie</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-lg border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:bg-neutral-800"
        >
          Lock Session
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => sendCommand({ cmd: "calibrate" })}
          className="rounded-lg bg-neutral-800 px-3.5 py-2 text-xs font-medium hover:bg-neutral-700 disabled:opacity-50"
        >
          Calibrate
        </button>

        <select
          aria-label="Jog direction"
          value={direction}
          onChange={(e) => setDirection(e.target.value === "rev" ? "rev" : "fwd")}
          className="rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-xs"
        >
          <option value="fwd">fwd</option>
          <option value="rev">rev</option>
        </select>

        <input
          type="number"
          aria-label="Jog steps"
          min={1}
          max={10000}
          value={steps}
          onChange={(e) => setSteps(Math.max(1, Math.min(10000, Number(e.target.value) || 1)))}
          className="w-24 rounded-lg border border-neutral-700 bg-neutral-950 px-2.5 py-2 text-xs"
        />

        <button
          type="button"
          disabled={busy}
          onClick={() => sendCommand({ cmd: "jog", dir: direction, steps })}
          className="rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
        >
          Jog
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => sendCommand({ cmd: "estop" })}
          className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
        >
          E-Stop
        </button>
      </div>

      <div className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-xs text-emerald-400">
        {statusText}
      </div>
    </section>
  );
}
