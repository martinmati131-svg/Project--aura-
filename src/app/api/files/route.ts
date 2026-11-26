import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const BUCKET = process.env.AURA_CLOUD_BUCKET || "aura-cloud";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase environment variables");
  }

  return createClient(url, key);
}

function sanitizeFolder(folder: string | null): string {
  if (!folder) return "";
  return folder
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .join("/");
}

export async function GET(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const folder = sanitizeFolder(request.nextUrl.searchParams.get("folder"));

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .list(folder || undefined, {
        limit: 100,
        offset: 0,
        sortBy: { column: "name", order: "asc" },
      });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const files = await Promise.all(
      (data || [])
        .filter((item) => item.name !== ".emptyFolderPlaceholder")
        .map(async (item) => {
          const objectPath = folder ? `${folder}/${item.name}` : item.name;
          const isFolder = !item.id && !item.metadata;
          let url: string | null = null;

          if (!isFolder) {
            const { data: signed } = await supabase.storage
              .from(BUCKET)
              .createSignedUrl(objectPath, 3600);
            url = signed?.signedUrl ?? null;
          }

          return {
            name: item.name,
            path: objectPath,
            isFolder,
            size: item.metadata?.size ?? null,
            mimeType: item.metadata?.mimetype ?? null,
            updatedAt: item.updated_at ?? null,
            url,
          };
        })
    );

    return NextResponse.json({ bucket: BUCKET, folder, files });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list files";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const formData = await request.formData();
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
    const arrayBuffer = await file.arrayBuffer();

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .upload(objectPath, Buffer.from(arrayBuffer), {
        contentType: file.type || "application/octet-stream",
        upsert: true,
      });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json(
      { ok: true, path: data.path, name: safeName, size: file.size },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
