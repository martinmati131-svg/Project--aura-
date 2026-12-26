// aura Worker - entry module (what CI deploys).
// Routes: GET /health | POST /chat | GET /chat/:id | DELETE /chat/:id | cron */30
import {
  DEFAULT_MODEL,
  LORA_MODEL,
  LORA_NAME,
  GATEWAY,
  SYSTEM_PROMPT,
  NL,
  HISTORY_LIMIT,
  MAX_CHARS,
  cors,
  json,
  q,
  authorized,
  clampTokens,
  clean,
  fk,
  logUsage,
  saveAssistant,
} from "./lib.js";

// Tee the SSE stream: the client gets bytes immediately, we accumulate the text
// and persist message + usage once the stream ends.
const tap = (env, ctx, id, model) => {
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  let usage = null;
  return new TransformStream({
    transform(chunk, ctrl) {
      ctrl.enqueue(chunk);
      try {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split(NL);
        buf = lines.pop() || "";
        for (const line of lines) {
          const t = line.trim();
          if (!t.startsWith("data:")) continue;
          const payload = t.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let evt;
          try {
            evt = JSON.parse(payload);
          } catch {
            continue;
          }
          if (typeof evt.response === "string") text += evt.response;
          if (evt.usage) usage = evt.usage;
        }
      } catch (err) {
        console.error("stream tap failed", err && err.message ? err.message : err);
      }
    },
    flush() {
      ctx.waitUntil((async () => {
        const mid = await saveAssistant(env, id, text, model);
        await logUsage(env, {
          conversationId: id,
          messageId: mid,
          model,
          promptTokens: usage ? usage.prompt_tokens : 0,
          completionTokens: usage ? usage.completion_tokens : 0,
        });
      })());
    },
  });
};

export default {
  async fetch(req, env, ctx) {
    const p = new URL(req.url).pathname;
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(req, env) });
    }
    if (p === "/health") {
      return json(
        {
          ok: true,
          model: DEFAULT_MODEL,
          lora_model: LORA_MODEL,
          lora: LORA_NAME,
          gateway: GATEWAY.id,
          db: "Aura_db",
          auth: env.AURA_API_KEY ? "required" : "open",
        },
        200,
        req,
        env
      );
    }
    if (p.startsWith("/chat/") && (req.method === "GET" || req.method === "DELETE")) {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401, req, env);
      const id = p.slice(6);
      if (!id) return json({ error: "not found" }, 404, req, env);
      if (req.method === "DELETE") {
        await fk(env);
        await q(env, "DELETE FROM conversations WHERE id=?", id).run();
        return json({ deleted: id }, 200, req, env);
      }
      const c = await q(
        env,
        "SELECT id,title,created_at,updated_at FROM conversations WHERE id=?",
        id
      ).first();
      if (!c) return json({ error: "not found" }, 404, req, env);
      const { results } = await q(
        env,
        "SELECT role,content,model,created_at FROM messages WHERE conversation_id=? ORDER BY id",
        id
      ).all();
      return json({ conversation: c, messages: results || [] }, 200, req, env);
    }
    if (p !== "/chat") return json({ error: "not found" }, 404, req, env);
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405, req, env);
    if (!authorized(req, env)) return json({ error: "unauthorized" }, 401, req, env);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "invalid json" }, 400, req, env);
    }
    const incoming =
      clean(body && body.messages) ||
      (body && typeof body.prompt === "string" && body.prompt.trim()
        ? [{ role: "user", content: String(body.prompt).slice(0, MAX_CHARS) }]
        : null);
    if (!incoming) return json({ error: "provide prompt or messages" }, 400, req, env);

    const useLora = body && body.lora === true;
    const model = useLora ? LORA_MODEL : DEFAULT_MODEL;
    try {
      await fk(env);
      const id =
        (body && typeof body.conversation_id === "string" && body.conversation_id) ||
        crypto.randomUUID();
      if (!(body && body.conversation_id)) {
        const first = incoming.find((m) => m.role === "user");
        await q(
          env,
          "INSERT INTO conversations (id,title) VALUES (?,?)",
          id,
          String((first && first.content) || "chat").slice(0, 60)
        ).run();
      }
      const { results } = await q(
        env,
        "SELECT role,content FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?",
        id,
        HISTORY_LIMIT
      ).all();
      const history = (results || []).reverse();
      const lastUser = [...incoming].reverse().find((m) => m.role === "user");
      if (lastUser) {
        await q(
          env,
          "INSERT INTO messages (conversation_id,role,content) VALUES (?,?,?)",
          id,
          "user",
          lastUser.content
        ).run();
      }
      const input = {
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...history, ...incoming],
        max_tokens: clampTokens(body && body.max_tokens),
      };
      if (useLora) input.lora = LORA_NAME;
      if (body && body.stream) {
        const st = await env.AI.run(model, { ...input, stream: true }, { gateway: GATEWAY });
        return new Response(st.pipeThrough(tap(env, ctx, id, model)), {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            "X-Conversation-Id": id,
            "X-Model": model,
            ...cors(req, env),
          },
        });
      }
      const out = await env.AI.run(model, input, { gateway: GATEWAY });
      const text = String((out && out.response) || "");
      const mid = await saveAssistant(env, id, text, model);
      const u = (out && out.usage) || {};
      ctx.waitUntil(
        logUsage(env, {
          conversationId: id,
          messageId: mid,
          model,
          promptTokens: u.prompt_tokens,
          completionTokens: u.completion_tokens,
        })
      );
      return json(
        { conversation_id: id, model, lora: useLora ? LORA_NAME : null, response: text },
        200,
        req,
        env
      );
    } catch (err) {
      console.error("chat failed", err && err.message ? err.message : err);
      return json({ error: "request failed" }, 502, req, env);
    }
  },
  // Keeps the */30 trigger healthy and records a heartbeat.
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const c = await q(env, "SELECT count(*) AS n FROM conversations").first();
        const m = await q(env, "SELECT count(*) AS n FROM messages").first();
        const u = await q(env, "SELECT count(*) AS n FROM usage_events").first();
        console.log(
          JSON.stringify({
            event: "cron",
            cron: event.cron,
            scheduledTime: event.scheduledTime,
            conversations: (c && c.n) || 0,
            messages: (m && m.n) || 0,
            usage_events: (u && u.n) || 0,
          })
        );
      } catch (err) {
        console.error("cron failed", err && err.message ? err.message : err);
      }
    })());
  },
};
