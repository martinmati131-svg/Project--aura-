// aura Worker — opt-in LoRA path. Default behaviour unchanged (glm-4.7-flash).
// Includes 0002 wiring: PRAGMA foreign_keys = ON, usage_events, and teed stream persistence.

const M = "@cf/zai-org/glm-4.7-flash";
const LORA_MODEL = "@cf/mistral/mistral-7b-instruct-v0.2-lora";
const LORA_NAME = "Aura-lora";
const G = { id: "default" };
const MAX_TOKENS = 2048;
const MAX_IN = 40;
const MAX_CHARS = 8000;

const C = (r) => ({
  "Access-Control-Allow-Origin": r.headers.get("Origin") || "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
});

const J = (b, s, r) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: { "Content-Type": "application/json", ...C(r) },
  });

const P = (e, s, ...a) => e.Aura_db.prepare(s).bind(...a);

const clampTokens = (v) =>
  Math.min(Math.max(1, Math.floor(Number(v) || 512)), MAX_TOKENS);

const clean = (msgs) =>
  (Array.isArray(msgs) ? msgs : [])
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        m.content != null
    )
    .slice(-MAX_IN)
    .map((m) => ({
      role: m.role,
      content: String(m.content).slice(0, MAX_CHARS),
    }));

const eat = (st, chunk) => {
  st.buf += chunk;
  const lines = st.buf.split("\n");
  st.buf = lines.pop() || "";
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith("data:")) continue;
    const d = t.slice(5).trim();
    if (!d || d === "[DONE]") continue;
    try {
      const j = JSON.parse(d);
      const piece =
        typeof j?.response === "string"
          ? j.response
          : typeof j?.choices?.[0]?.delta?.content === "string"
          ? j.choices[0].delta.content
          : "";
      if (piece) st.text += piece;
    } catch {}
  }
};

async function fk(e) {
  try {
    await e.Aura_db.prepare("PRAGMA foreign_keys = ON").run();
  } catch (err) {
    console.error("pragma failed", err?.message || err);
  }
}

async function logUsage(e, u) {
  const pt = Math.max(0, Math.floor(Number(u.promptTokens) || 0));
  const ct = Math.max(0, Math.floor(Number(u.completionTokens) || 0));
  try {
    await P(
      e,
      "INSERT INTO usage_events (user_id,conversation_id,message_id,model,prompt_tokens,completion_tokens,total_tokens,neurons) VALUES (?,?,?,?,?,?,?,?)",
      u.userId ?? null,
      u.conversationId ?? null,
      u.messageId ?? null,
      u.model,
      pt,
      ct,
      pt + ct,
      u.neurons ?? null
    ).run();
  } catch (err) {
    console.error("usage log failed", err?.message || err);
  }
}

async function saveAssistant(e, id, text, model) {
  if (!text) return null;
  const r = await P(
    e,
    "INSERT INTO messages (conversation_id,role,content,model) VALUES (?,?,?,?)",
    id,
    "assistant",
    text,
    model
  ).run();
  await P(
    e,
    "UPDATE conversations SET updated_at=unixepoch() WHERE id=?",
    id
  ).run();
  return r?.meta?.last_row_id ?? null;
}

async function persistStream(st, env, id, model) {
  const dec = new TextDecoder();
  const state = { buf: "", text: "" };
  try {
    for await (const c of st) eat(state, dec.decode(c, { stream: true }));
    eat(state, dec.decode() + "\n");
  } catch (err) {
    console.error("stream read failed", err?.message || err);
    return;
  }

  try {
    const mid = await saveAssistant(env, id, state.text, model);
    await logUsage(env, {
      conversationId: id,
      messageId: mid,
      model,
      promptTokens: 0,
      completionTokens: 0,
    });
  } catch (err) {
    console.error("stream persist failed", err?.message || err);
  }
}

export default {
  async fetch(req, env, ctx) {
    const p = new URL(req.url).pathname;

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: C(req) });
    }

    if (p === "/health") {
      return J(
        {
          ok: true,
          model: M,
          lora_model: LORA_MODEL,
          lora: LORA_NAME,
          gateway: G.id,
          db: "Aura_db",
        },
        200,
        req
      );
    }

    if (p.startsWith("/chat/") && req.method === "GET") {
      const id = p.slice(6);
      const c = await P(
        env,
        "SELECT id,title,created_at FROM conversations WHERE id=?",
        id
      ).first();
      if (!c) return J({ error: "not found" }, 404, req);
      const { results } = await P(
        env,
        "SELECT role,content,created_at FROM messages WHERE conversation_id=? ORDER BY id",
        id
      ).all();
      return J({ conversation: c, messages: results || [] }, 200, req);
    }

    if (p !== "/chat") return J({ error: "not found" }, 404, req);
    if (req.method !== "POST") return J({ error: "method not allowed" }, 405, req);

    let b;
    try {
      b = await req.json();
    } catch {
      return J({ error: "invalid json" }, 400, req);
    }

    const raw =
      Array.isArray(b?.messages) && b.messages.length
        ? b.messages
        : typeof b?.prompt === "string" && b.prompt.trim()
        ? [{ role: "user", content: b.prompt }]
        : null;
    const inc = raw ? clean(raw) : null;
    if (!inc || !inc.length) {
      return J({ error: "provide prompt or messages" }, 400, req);
    }

    const useLora = b?.lora === true;
    const model = useLora ? LORA_MODEL : M;

    try {
      await fk(env);
      const id =
        (typeof b?.conversation_id === "string" && b.conversation_id) ||
        crypto.randomUUID();

      if (!b?.conversation_id) {
        const u = inc.find((m) => m.role === "user");
        await P(
          env,
          "INSERT INTO conversations (id,title) VALUES (?,?)",
          id,
          String(u?.content || "chat").slice(0, 60)
        ).run();
      }

      const { results } = await P(
        env,
        "SELECT role,content FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT 40",
        id
      ).all();
      const h = (results || []).reverse();

      const lu = [...inc].reverse().find((m) => m.role === "user");
      if (lu) {
        await P(
          env,
          "INSERT INTO messages (conversation_id,role,content) VALUES (?,?,?)",
          id,
          "user",
          String(lu.content)
        ).run();
      }

      const aiOpts = { gateway: G };
      const input = {
        messages: [
          { role: "system", content: "You are Aura, a helpful assistant." },
          ...h,
          ...inc,
        ],
        max_tokens: clampTokens(b.max_tokens),
        ...(useLora ? { lora: LORA_NAME } : {}),
      };

      if (b.stream) {
        const st = await env.AI.run(model, { ...input, stream: true }, aiOpts);
        const [toClient, toLog] = st.tee();
        ctx.waitUntil(persistStream(toLog, env, id, model));
        return new Response(toClient, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            "X-Conversation-Id": id,
            "X-Model": model,
            ...C(req),
          },
        });
      }

      const r2 = await env.AI.run(model, input, aiOpts);
      const tx = String(r2?.response ?? r2?.choices?.[0]?.message?.content ?? "");
      const mid = await saveAssistant(env, id, tx, model);
      await logUsage(env, {
        conversationId: id,
        messageId: mid,
        model,
        promptTokens: r2?.usage?.prompt_tokens,
        completionTokens: r2?.usage?.completion_tokens,
      });

      return J(
        {
          conversation_id: id,
          model,
          lora: useLora ? LORA_NAME : null,
          response: tx,
        },
        200,
        req
      );
    } catch (e) {
      return J(
        { error: "request failed", detail: String(e?.message || e) },
        502,
        req
      );
    }
  },
};
