"use client";

import { useEffect, useState } from "react";

type HistoryEntry = {
  mse: number;
  preds: number[];
};

type XorCheckpoint = {
  schema: string;
  project: string;
  runtime: string;
  generated_at: string;
  seed: number;
  epochs: number;
  lr: number;
  metrics: {
    final_mse: number;
    accuracy: number;
  };
  history: Record<string, HistoryEntry>;
};

export function XorCheckpointCard() {
  const [data, setData] = useState<XorCheckpoint | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/artifacts/xor_checkpoint.json", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<XorCheckpoint>;
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load checkpoint");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <div className="rounded-lg border border-red-500/40 bg-red-950/20 p-4 text-sm text-red-400">
        Checkpoint error: {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-lg border border-zinc-800 p-4 text-sm text-zinc-400">
        Loading XOR checkpoint…
      </div>
    );
  }

  const steps = Object.keys(data.history).sort((a, b) => Number(a) - Number(b));

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-zinc-100">XOR Model Checkpoint</h2>
        <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300">
          {data.schema}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="text-xs text-zinc-400">Accuracy</div>
          <div className="font-mono text-emerald-400">
            {(data.metrics.accuracy * 100).toFixed(1)}%
          </div>
        </div>
        <div>
          <div className="text-xs text-zinc-400">Final MSE</div>
          <div className="font-mono text-zinc-100">{data.metrics.final_mse}</div>
        </div>
        <div>
          <div className="text-xs text-zinc-400">Epochs / LR</div>
          <div className="font-mono text-zinc-100">
            {data.epochs} / {data.lr}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-xs text-zinc-300">
          <thead>
            <tr className="border-b border-zinc-800 text-zinc-400">
              <th className="py-1 pr-3">Step</th>
              <th className="py-1 pr-3">MSE</th>
              <th className="py-1">Preds [00, 01, 10, 11]</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((step) => (
              <tr key={step} className="border-b border-zinc-900 last:border-0">
                <td className="py-1 pr-3">{step}</td>
                <td className="py-1 pr-3">{data.history[step].mse}</td>
                <td className="py-1">[{data.history[step].preds.join(", ")}]</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
