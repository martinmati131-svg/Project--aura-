import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs/promises";
import path from "node:path";

const BUCKET = process.env.AURA_CLOUD_BUCKET || "aura-cloud";
const LOCAL_STORE_DIR =
  process.env.AURA_LOCAL_STORAGE_DIR ||
  path.join(process.cwd(), ".aura-storage");

function sanitizeFolder(folder: string | null): string {
  if (!folder) return "";
  return folder.replace(/^\/+|\/+$/g, "").replace(/\.\./g, "");
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key || url.includes("YOUR-PROJECT-REF")) {
    return null;
  }
  return createClient(url, key);
}

async function listLocal(folder: string) {
  const targetDir = path.join(LOCAL_STORE_DIR, folder);
  await fs.mkdir(targetDir, { recursive: true });
  const entries = await fs.readdir(targetDir, { withFileTypes: true });
  return entries.map((entry) => ({
    name: entry.name,
    id: entry.name,
    isFolder: entry.isDirectory(),
    size: 0,
  }));
}

export async function GET(req: NextRequest) {
  const folder = sanitizeFolder(req.nextUrl.searchParams.get("path"));
  const supabase = getSupabaseAdmin();

  if (supabase) {
    try {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .list(folder || undefined, { limit: 100 });
      if (!error && data) {
        return NextResponse.json({
          source: "supabase",
          path: folder ? `/${folder}` : "/",
          files: data,
        });
      }
    } catch {
      // Fall back to local storage when Supabase DNS/network is unavailable
    }
  }

  try {
    const files = await listLocal(folder);
    return NextResponse.json({
      source: "local",
      path: folder ? `/${folder}` : "/",
      files,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list files";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const entry = formData.get("file");
    const folder = sanitizeFolder(formData.get("folder") as string | null);

    if (!entry || typeof entry === "string") {
      return NextResponse.json(
        { error: "No file provided in FormData field 'file'" },
        { status: 400 }
      );
    }

    const file = entry as File;
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const objectPath = folder ? `${folder}/${safeName}` : safeName;
    const buffer = Buffer.from(await file.arrayBuffer());

    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        const { data, error } = await supabase.storage
          .from(BUCKET)
          .upload(objectPath, buffer, {
            contentType: file.type || "application/octet-stream",
            upsert: true,
          });
        if (!error && data) {
          return NextResponse.json(
            { ok: true, source: "supabase", path: data.path, name: safeName, size: file.size },
            { status: 201 }
          );
        }
      } catch {
        // Fall back to local storage when Supabase is unreachable
      }
    }

    const targetDir = path.join(LOCAL_STORE_DIR, folder);
    await fs.mkdir(targetDir, { recursive: true });
    const fullFilePath = path.join(targetDir, safeName);
    await fs.writeFile(fullFilePath, buffer);

    return NextResponse.json(
      { ok: true, source: "local", path: objectPath, name: safeName, size: file.size },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
