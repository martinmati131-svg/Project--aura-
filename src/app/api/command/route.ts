import { NextRequest, NextResponse } from "next/server";
import { constantTimeMatch, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";

export const dynamic = "force-dynamic";

const ALLOWED_COMMANDS = new Set(["calibrate", "jog", "estop"]);

function isRequestAuthorized(req: NextRequest, bridgeToken: string): boolean {
  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (verifySessionToken(cookieToken)) {
    return true;
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const [scheme, bearerToken] = authHeader.split(/\s+/, 2);
  if (scheme?.toLowerCase() === "bearer" && bearerToken) {
    return constantTimeMatch(bearerToken, bridgeToken);
  }

  return false;
}

export async function POST(req: NextRequest) {
  const token = process.env.AURA_API_TOKEN;
  const bridgeUrl = process.env.AURA_BRIDGE_URL ?? "http://127.0.0.1:8000";

  if (!token) {
    return NextResponse.json({ error: "Server auth token not configured" }, { status: 500 });
  }

  if (!isRequestAuthorized(req, token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.cmd !== "string" || !ALLOWED_COMMANDS.has(body.cmd)) {
    return NextResponse.json({ error: "Invalid command payload" }, { status: 400 });
  }

  try {
    const res = await fetch(`${bridgeUrl}/command`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ ok: res.ok }));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: "Failed to reach command bridge" }, { status: 502 });
  }
}
