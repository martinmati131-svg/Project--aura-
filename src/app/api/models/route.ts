import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

interface ModelManifest {
  model_id: string;
  architecture?: string;
  max_depth?: number;
  dataset?: string;
  accuracy?: number;
  feature_names?: string[];
  class_names?: string[];
  sample_predictions?: string[];
  artifact?: string;
  updated_at?: string;
}

export async function GET() {
  const baseDir = path.join(process.cwd(), "artifacts", "models");

  try {
    const entries = await fs.readdir(baseDir, { withFileTypes: true });
    const models: ModelManifest[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifestPath = path.join(baseDir, entry.name, "manifest.json");
      try {
        const raw = await fs.readFile(manifestPath, "utf8");
        const parsed = JSON.parse(raw) as ModelManifest;
        if (parsed && typeof parsed.model_id === "string") {
          models.push(parsed);
        }
      } catch {
        // Skip incomplete or malformed model directories
      }
    }

    models.sort((a, b) =>
      String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? ""))
    );

    return NextResponse.json({ ok: true, models });
  } catch {
    return NextResponse.json({ ok: true, models: [] });
  }
}
