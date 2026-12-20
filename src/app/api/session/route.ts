import { NextRequest, NextResponse } from "next/server";
import {
  constantTimeMatch,
  createSessionToken,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);

  if (!payload) {
    return NextResponse.json(
      { ok: false, authenticated: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  return NextResponse.json({
    ok: true,
    authenticated: true,
    subject: payload.sub,
    expiresAt: payload.exp,
  });
}

export async function POST(req: NextRequest) {
  const expectedKey = process.env.AURA_OPERATOR_KEY || process.env.AURA_API_TOKEN;
  if (!expectedKey) {
    return NextResponse.json({ error: "Operator auth not configured" }, { status: 500 });
  }

  const body = (await req.json().catch(() => null)) as { key?: string } | null;
  const providedKey = typeof body?.key === "string" ? body.key : "";

  if (!providedKey || !constantTimeMatch(providedKey, expectedKey)) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const token = createSessionToken("aura-operator");
  const res = NextResponse.json({ ok: true, authenticated: true });

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });

  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, authenticated: false });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
