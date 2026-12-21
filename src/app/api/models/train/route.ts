import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

interface TrainRequestBody {
  modelId?: unknown;
  maxDepth?: unknown;
  testSize?: unknown;
}

const MODEL_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export async function POST(req: NextRequest) {
  let body: TrainRequestBody = {};
  try {
    body = (await req.json()) as TrainRequestBody;
  } catch {
    body = {};
  }

  const rawModelId =
    typeof body.modelId === "string" && body.modelId.trim()
      ? body.modelId.trim()
      : "iris-tree-v1";

  if (!MODEL_ID_RE.test(rawModelId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid modelId. Use letters, numbers, ., _, or - (max 64)." },
      { status: 400 }
    );
  }

  const maxDepthNum =
    typeof body.maxDepth === "number" && Number.isFinite(body.maxDepth)
      ? Math.trunc(body.maxDepth)
      : 3;
  if (maxDepthNum < 1 || maxDepthNum > 16) {
    return NextResponse.json(
      { ok: false, error: "maxDepth must be between 1 and 16." },
      { status: 400 }
    );
  }

  const testSizeNum =
    typeof body.testSize === "number" && Number.isFinite(body.testSize)
      ? body.testSize
      : 0.2;
  if (testSizeNum <= 0.05 || testSizeNum >= 0.6) {
    return NextResponse.json(
      { ok: false, error: "testSize must be between 0.05 and 0.6." },
      { status: 400 }
    );
  }

  const cwd = process.cwd();
  const scriptPath = path.join(cwd, "scripts", "train_aura_tree.py");

  try {
    await fs.access(scriptPath);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Missing scripts/train_aura_tree.py on server." },
      { status: 404 }
    );
  }

  const pythonBin = process.env.AURA_PYTHON_BIN || "python3";
  const args = [
    scriptPath,
    "--model-id",
    rawModelId,
    "--max-depth",
    String(maxDepthNum),
    "--test-size",
    String(testSizeNum),
    "--out-dir",
    path.join(cwd, "artifacts", "models"),
    "--json",
  ];

  try {
    const { stdout } = await execFileAsync(pythonBin, args, {
      cwd,
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
    });

    const lastLine = stdout.trim().split("\n").pop() ?? "{}";
    const manifest = JSON.parse(lastLine);
    return NextResponse.json({ ok: true, manifest });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Training job failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
