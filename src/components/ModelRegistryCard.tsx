"use client";

import { useCallback, useEffect, useState } from "react";

interface ModelManifest {
  model_id: string;
  architecture?: string;
  max_depth?: number;
  dataset?: string;
  accuracy?: number;
  feature_names?: string[];
  class_names?: string[];
  sample_predictions?: string[];
  updated_at?: string;
}

export function ModelRegistryCard() {
  const [models, setModels] = useState<ModelManifest[]>([]);
  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [modelId, setModelId] = useState("iris-tree-v1");
  const [maxDepth, setMaxDepth] = useState(3);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/models", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setModels(Array.isArray(data?.models) ? data.models : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load models");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await loadModels();
      if (!active) return;
    })();
    return () => {
      active = false;
    };
  }, [loadModels]);

  const handleTrain = async () => {
    setTraining(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/models/train", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: modelId.trim() || "iris-tree-v1",
          maxDepth,
          testSize: 0.2,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      const acc =
        typeof data?.manifest?.accuracy === "number"
          ? ` (${(data.manifest.accuracy * 100).toFixed(2)}%)`
          : "";
      setStatusMsg(`Trained ${data?.manifest?.model_id ?? modelId}${acc}`);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Training failed");
    } finally {
      setTraining(false);
    }
  };

  return (
    <section className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-neutral-100">
            AURA Model Registry
          </h2>
          <p className="text-xs text-neutral-400">
            Manifests from{" "}
            <code className="text-neutral-300">artifacts/models/*/manifest.json</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            aria-label="Model ID"
            placeholder="iris-tree-v1"
            className="w-36 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-100 focus:border-emerald-500 focus:outline-none"
          />
          <label className="flex items-center gap-1 text-neutral-400">
            <span>depth</span>
            <input
              type="number"
              min={1}
              max={16}
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value) || 3)}
              className="w-14 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-neutral-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>
          <button
            type="button"
            disabled={training}
            onClick={() => void handleTrain()}
            className="rounded border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            {training ? "Training…" : "Train"}
          </button>
          <button
            type="button"
            disabled={loading || training}
            onClick={() => void loadModels()}
            className="rounded border border-neutral-700 px-2.5 py-1 text-neutral-200 hover:border-neutral-500 disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {statusMsg && (
        <p className="text-xs text-emerald-300">{statusMsg}</p>
      )}

      {loading && (
        <p className="text-xs text-neutral-400">Loading model manifests…</p>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}

      {!loading && !error && models.length === 0 && (
        <p className="text-xs text-neutral-400">
          No trained bundles yet. Click <strong className="text-neutral-200">Train</strong> or run{" "}
          <code className="text-neutral-300">
            python3 scripts/train_aura_tree.py --model-id iris-tree-v1 --json
          </code>
          .
        </p>
      )}

      {!loading && !error && models.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-800 text-neutral-400">
              <tr>
                <th className="py-2 pr-3">Model ID</th>
                <th className="py-2 pr-3">Architecture</th>
                <th className="py-2 pr-3">Dataset</th>
                <th className="py-2 pr-3">Accuracy</th>
                <th className="py-2 pr-3">Classes</th>
                <th className="py-2">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-900 text-neutral-200">
              {models.map((m) => (
                <tr key={m.model_id}>
                  <td className="py-2 pr-3 font-mono text-emerald-300">
                    {m.model_id}
                  </td>
                  <td className="py-2 pr-3">
                    {m.architecture ?? "Model"}
                    {typeof m.max_depth === "number" ? ` (d=${m.max_depth})` : ""}
                  </td>
                  <td className="py-2 pr-3">{m.dataset ?? "—"}</td>
                  <td className="py-2 pr-3">
                    {typeof m.accuracy === "number"
                      ? `${(m.accuracy * 100).toFixed(2)}%`
                      : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    {m.class_names?.length ? m.class_names.join(", ") : "—"}
                  </td>
                  <td className="py-2 text-neutral-400">
                    {m.updated_at
                      ? new Date(m.updated_at).toLocaleString()
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
