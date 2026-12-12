"use client";

import React, { useCallback, useEffect, useState } from "react";

interface CloudItem {
  name: string;
  path: string;
  isFolder: boolean;
  size: number | null;
  mimeType: string | null;
  updatedAt: string | null;
  url: string | null;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AuraCloudPage() {
  const [folder, setFolder] = useState<string>("");
  const [files, setFiles] = useState<CloudItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [uploading, setUploading] = useState<boolean>(false);
  const [status, setStatus] = useState<string>("");
  const [error, setError] = useState<string>("");

  const loadFiles = useCallback(async (targetFolder: string) => {
    setLoading(true);
    setError("");
    try {
      const qs = targetFolder
        ? `?folder=${encodeURIComponent(targetFolder)}`
        : "";
      const res = await fetch(`/api/files${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load files");
      }
      setFiles(data.files || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading files");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const qs = folder ? `?folder=${encodeURIComponent(folder)}` : "";
    fetch(`/api/files${qs}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load files");
        }
        return data.files || [];
      })
      .then((nextFiles) => {
        if (!cancelled) {
          setFiles(nextFiles);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Error loading files");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [folder]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError("");
    setStatus(`Uploading ${file.name}...`);

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (folder) {
        formData.append("folder", folder);
      }

      const res = await fetch("/api/files", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Upload failed");
      }

      setStatus(`Uploaded ${data.name}`);
      await loadFiles(folder);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload error");
      setStatus("");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  function navigateUp() {
    if (!folder) return;
    const parts = folder.split("/");
    parts.pop();
    setFolder(parts.join("/"));
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              AURA Cloud
            </h1>
            <p className="text-sm text-zinc-400">
              Path: <span className="font-mono text-zinc-200">/{folder}</span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            {folder && (
              <button
                type="button"
                onClick={navigateUp}
                className="px-3 py-2 text-sm rounded-lg bg-zinc-800 hover:bg-zinc-700 transition"
              >
                ← Up
              </button>
            )}
            <label className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer transition">
              {uploading ? "Uploading..." : "+ Upload File"}
              <input
                type="file"
                onChange={handleUpload}
                disabled={uploading}
                className="hidden"
              />
            </label>
          </div>
        </header>

        {status && (
          <div className="rounded-lg bg-emerald-950/60 border border-emerald-800 px-4 py-2.5 text-sm text-emerald-300">
            {status}
          </div>
        )}

        {error && (
          <div className="rounded-lg bg-red-950/60 border border-red-800 px-4 py-2.5 text-sm text-red-300">
            {error}
          </div>
        )}

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm text-zinc-400">Loading files...</div>
          ) : files.length === 0 ? (
            <div className="p-6 text-sm text-zinc-400">
              No files in this folder yet.
            </div>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {files.map((item) => (
                <li
                  key={item.path}
                  className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-800/40"
                >
                  <div className="min-w-0">
                    {item.isFolder ? (
                      <button
                        type="button"
                        onClick={() => setFolder(item.path)}
                        className="font-medium text-sky-400 hover:underline truncate block text-left"
                      >
                        📁 {item.name}
                      </button>
                    ) : (
                      <span className="font-medium text-zinc-100 truncate block">
                        📄 {item.name}
                      </span>
                    )}
                    <span className="text-xs text-zinc-400">
                      {item.isFolder ? "Folder" : formatBytes(item.size)}
                    </span>
                  </div>

                  {!item.isFolder && item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
                    >
                      Download
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
