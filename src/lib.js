// aura Worker - shared helpers, constants and D1 access.
// Imported by src/index.js (the entry module).
export const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";
export const LORA_MODEL = "@cf/mistral/mistral-7b-instruct-v0.2-lora";
export const LORA_NAME = "Aura-lora";
export const GATEWAY = { id: "default" };
export const SYSTEM_PROMPT = "You are Aura, a helpful assistant.";
export const NL = String.fromCharCode(10);
export const MAX_MESSAGES = 50;
export const MAX_CHARS = 8000;
export const MAX_TOKENS = 2048;
export const DEFAULT_TOKENS = 512;
export const HISTORY_LIMIT = 40;

const DEFAULT_ORIGINS = [
  "https://aura.powerdreams.top",
  "https://powerdreams.top",
  "https://chat.powerdreams.top", "http://localhost:8080", "https://martinmati131-svg.github.io",
  "https://www.powerdreams.top",
  "https://aura.martinmati131.workers.dev",
  "http://localhost:8788",
  "http://127.0.0.1:8788",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

const allowedOrigins = (env) =>
  (env.ALLOWED_ORIGINS ? String(env.ALLOWED_ORIGINS).split(",") : DEFAULT_ORIGINS)
    .map((o) => o.trim())
    .filter(Boolean);

export const cors = (req, env) => {
  const origin = req.headers.get("Origin");
  const h = {
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Expose-Headers": "X-Conversation-Id, X-Model",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (origin && allowedOrigins(env).includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
};

export const json = (body, status, req, env) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...cors(req, env),
    },
  });

export const q = (env, sql, ...args) => env.Aura_db.prepare(sql).bind(...args);

export const authorized = (req, env) => {
  const key = env.AURA_API_KEY;
  if (!key) return true;
  const m = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const a = new TextEncoder().encode(m[1].trim());
  const b = new TextEncoder().encode(String(key));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
};

export const clampTokens = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TOKENS;
  return Math.min(Math.floor(n), MAX_TOKENS);
};

export const clean = (msgs) => {
  if (!Array.isArray(msgs)) return null;
  const out = [];
  for (const m of msgs.slice(-MAX_MESSAGES)) {
    if (!m || typeof m !== "object") continue;
    if (m.role !== "user" && m.role !== "assistant") continue;
    const content = typeof m.content === "string" ? m.content.slice(0, MAX_CHARS) : "";
    if (!content.trim()) continue;
    out.push({ role: m.role, content });
  }
  return out.length ? out : null;
};

export const fk = async (env) => {
  try {
    await env.Aura_db.prepare("PRAGMA foreign_keys = ON").run();
  } catch (err) {
    console.error("pragma failed", err && err.message ? err.message : err);
  }
};

export const logUsage = async (env, u) => {
  const pt = Math.max(0, Math.floor(Number(u.promptTokens) || 0));
  const ct = Math.max(0, Math.floor(Number(u.completionTokens) || 0));
  try {
    await q(
      env,
      "INSERT INTO usage_events (user_id,conversation_id,message_id,model,prompt_tokens,completion_tokens,total_tokens,neurons) VALUES (?,?,?,?,?,?,?,?)",
      u.userId || null,
      u.conversationId || null,
      u.messageId || null,
      u.model,
      pt,
      ct,
      pt + ct,
      u.neurons || null
    ).run();
  } catch (err) {
    console.error("usage log failed", err && err.message ? err.message : err);
  }
};

export const saveAssistant = async (env, id, text, model, userId) => {
  if (!text || !id || !userId) return null;
  const owned = await getOwnedConversation(env, q, id, userId);
  if (!owned) return null;
  const r = await q(
    env,
    "INSERT INTO messages (conversation_id,role,content,model) VALUES (?,?,?,?)",
    id,
    "assistant",
    text,
    model
  ).run();
  await q(
    env,
    "UPDATE conversations SET updated_at=unixepoch() WHERE id=? AND user_id=?",
    id,
    userId
  ).run();
  return r && r.meta ? r.meta.last_row_id : null;
};

export const estimateTokens = (text) => Math.ceil(String(text || "").length / 4);

export async function getOwnedConversation(env, q, convId, userId) {
  if (!convId || !userId) return null;
  return q(
    env,
    "SELECT id, title, created_at, updated_at, user_id FROM conversations WHERE id=? AND user_id=?",
    convId,
    userId
  ).first();
}
