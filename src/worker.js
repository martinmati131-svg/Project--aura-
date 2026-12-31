const MODEL = "@cf/zai-org/glm-4.7-flash";
const GATEWAY = { id: "default" };
const SYSTEM = "You are Aura, a helpful assistant.";
const HISTORY_TURNS = 40;
const MAX_TOKENS_CAP = 2048;
const MAX_INCOMING = 20;

const corsHeaders = (req, env) => {
  const origin = req.headers.get("Origin") || "";
  const allow = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ok = allow.length === 0 || allow.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin || "*" : "null",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Expose-Headers": "X-Conversation-Id",
    Vary: "Origin",
  };
};

const json = (body, status, req, env) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...corsHeaders(req, env),
    },
  });

const q = (env, sql, ...args) => env.Aura_db.prepare(sql).bind(...args);

const safeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

// fail-open until AURA_API_KEY is set — set it before you share the URL
const authorized = (req, env) => {
  if (!env.AURA_API_KEY) return true;
  const h = req.headers.get("Authorization") || "";
  return safeEqual(h.startsWith("Bearer ") ? h.slice(7) : "", env.AURA_API_KEY);
};

const extractChunkText = (obj) => {
  if (!obj || typeof obj !== "object") return "";
  if (typeof obj.response === "string" && obj.response) return obj.response;
  if (typeof obj.output_text === "string") return obj.output_text;
  const deltaObj = obj?.choices?.[0]?.delta;
  if (deltaObj && typeof deltaObj === "object") {
    if (typeof deltaObj.content === "string" && deltaObj.content) return deltaObj.content;
    if (typeof deltaObj.reasoning_content === "string" && deltaObj.reasoning_content) {
      return deltaObj.reasoning_content;
    }
    if (typeof deltaObj.reasoning === "string" && deltaObj.reasoning) return deltaObj.reasoning;
  }
  const msgObj = obj?.choices?.[0]?.message;
  if (msgObj && typeof msgObj === "object") {
    if (typeof msgObj.content === "string" && msgObj.content) return msgObj.content;
    if (typeof msgObj.reasoning_content === "string" && msgObj.reasoning_content) {
      return msgObj.reasoning_content;
    }
    if (typeof msgObj.reasoning === "string" && msgObj.reasoning) return msgObj.reasoning;
  }
  return "";
};

const sseText = (raw) =>
  raw
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim())
    .filter((l) => l && l !== "[DONE]")
    .map((l) => {
      try {
        return extractChunkText(JSON.parse(l));
      } catch {
        return "";
      }
    })
    .join("");

const extractCompletionText = (res) => {
  if (!res || typeof res !== "object") return "";
  if (typeof res.response === "string" && res.response) return res.response;
  if (typeof res.output_text === "string" && res.output_text) return res.output_text;
  const msg = res?.choices?.[0]?.message?.content;
  if (typeof msg === "string" && msg) return msg;
  return "";
};

const worker = {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(req, env) });
    }
    if (pathname === "/health") {
      return json({ ok: true, model: MODEL, gateway: GATEWAY.id, db: "Aura_db" }, 200, req, env);
    }
    if (!authorized(req, env)) {
      return json({ error: "unauthorized" }, 401, req, env);
    }

    if (pathname === "/conversations" && req.method === "GET") {
      const { results } = await q(
        env,
        "SELECT id,title,created_at,updated_at FROM conversations ORDER BY updated_at DESC LIMIT 20"
      ).all();
      return json({ conversations: results || [] }, 200, req, env);
    }

    if (pathname.startsWith("/chat/") && req.method === "GET") {
      const id = decodeURIComponent(pathname.slice(6));
      const conv = await q(
        env,
        "SELECT id,title,created_at,updated_at FROM conversations WHERE id=?",
        id
      ).first();
      if (!conv) return json({ error: "not found" }, 404, req, env);
      const { results } = await q(
        env,
        "SELECT role,content,model,created_at FROM messages WHERE conversation_id=? ORDER BY id",
        id
      ).all();
      return json({ conversation: conv, messages: results || [] }, 200, req, env);
    }

    if (pathname !== "/chat") {
      return json({ error: "not found" }, 404, req, env);
    }
    if (req.method !== "POST") {
      return json({ error: "method not allowed" }, 405, req, env);
    }

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "invalid json" }, 400, req, env);
    }

    const incoming =
      Array.isArray(body?.messages) && body.messages.length
        ? body.messages
            .filter(
              (m) =>
                m &&
                typeof m.content === "string" &&
                m.content.trim() &&
                (m.role === "user" || m.role === "assistant")
            )
            .slice(-MAX_INCOMING)
            .map((m) => ({ role: m.role, content: m.content.trim() }))
        : typeof body?.prompt === "string" && body.prompt.trim()
          ? [{ role: "user", content: body.prompt.trim() }]
          : null;

    if (!incoming) return json({ error: "provide prompt or messages" }, 400, req, env);

    const lastUser = [...incoming].reverse().find((m) => m.role === "user");
    if (!lastUser) return json({ error: "no user message" }, 400, req, env);

    const requestedId =
      typeof body?.conversation_id === "string" && body.conversation_id.trim()
        ? body.conversation_id.trim()
        : null;
    const isNew = !requestedId;
    const convId = requestedId || crypto.randomUUID();

    try {
      if (isNew) {
        await q(
          env,
          "INSERT INTO conversations (id,title) VALUES (?,?)",
          convId,
          lastUser.content.slice(0, 60)
        ).run();
      } else {
        const exists = await q(env, "SELECT id FROM conversations WHERE id=?", convId).first();
        if (!exists) return json({ error: "conversation not found" }, 404, req, env);
      }

      const { results } = await q(
        env,
        "SELECT role,content FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?",
        convId,
        HISTORY_TURNS
      ).all();
      const history = (results || []).reverse();

      await q(
        env,
        "INSERT INTO messages (conversation_id,role,content) VALUES (?,?,?)",
        convId,
        "user",
        lastUser.content
      ).run();

      const priorMessages = isNew ? incoming.slice(0, -1) : [];
      const messages = [
        { role: "system", content: SYSTEM },
        ...history,
        ...priorMessages,
        { role: "user", content: lastUser.content },
      ];

      const max_tokens = Math.max(1, Math.min(Number(body?.max_tokens) || 512, MAX_TOKENS_CAP));
      const payload = { messages, max_tokens };

      if (body?.stream) {
        const upstream = await env.AI.run(
          MODEL,
          { ...payload, stream: true },
          { gateway: GATEWAY }
        );
        const [clientStream, bgStream] = upstream.body
          ? upstream.body.tee()
          : [upstream, upstream];

        ctx.waitUntil(
          (async () => {
            const reader = bgStream.getReader();
            const decoder = new TextDecoder();
            let raw = "";
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                raw += decoder.decode(value, { stream: true });
              }
              raw += decoder.decode();
            } finally {
              reader.releaseLock();
            }
            const text = sseText(raw).trim();
            if (!text) return;
            await q(
              env,
              "INSERT INTO messages (conversation_id,role,content,model) VALUES (?,?,?,?)",
              convId,
              "assistant",
              text,
              MODEL
            ).run();
            await q(
              env,
              "UPDATE conversations SET updated_at=unixepoch() WHERE id=?",
              convId
            ).run();
          })()
        );

        return new Response(clientStream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            "X-Conversation-Id": convId,
            ...corsHeaders(req, env),
          },
        });
      }

      const res = await env.AI.run(MODEL, payload, { gateway: GATEWAY });
      const text = extractCompletionText(res);
      if (text) {
        await q(
          env,
          "INSERT INTO messages (conversation_id,role,content,model) VALUES (?,?,?,?)",
          convId,
          "assistant",
          text,
          MODEL
        ).run();
      }
      ctx.waitUntil(
        q(env, "UPDATE conversations SET updated_at=unixepoch() WHERE id=?", convId).run()
      );
      return json({ conversation_id: convId, model: MODEL, response: text }, 200, req, env);
    } catch (err) {
      console.error("chat failed", { convId, message: err?.message, stack: err?.stack });
      return json({ error: "request failed" }, 502, req, env);
    }
  },
};

export default worker;
