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
    void loadModels();
  }, [loadModels]);

  return (
    <section className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-neutral-100">
            AURA Model Registry
          </h2>
          <p className="text-xs text-neutral-400">
            Manifests from <code className="text-neutral-300">artifacts/models/*/manifest.json</code>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadModels()}
          className="rounded border border-neutral-700 px-2.5 py-1 text-xs text-neutral-200 hover:border-neutral-500"
        >
          Refresh
        </button>
      </div>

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
          No trained bundles yet. Run{" "}
          <code className="text-neutral-300">
            python3 scripts/train_aura_tree.py --model-id iris-tree-v1 --json
          </code>{" "}
          to register one.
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
