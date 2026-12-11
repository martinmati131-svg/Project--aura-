import { DurableObject } from "cloudflare:workers";

export interface Env {
  AI: Ai;
  ASSISTANT: DurableObjectNamespace<Assistant>;
}

interface AiRequestBody {
  prompt?: string;
  session?: string;
}

export class Assistant extends DurableObject<Env> {
  async getHistory(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>("history")) ?? [];
  }

  async chat(prompt: string): Promise<string> {
    const history = await this.getHistory();
    const nextHistory = [...history.slice(-8), `User: ${prompt}`];

    const result = (await this.env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
      messages: [
        {
          role: "system",
          content: "You are the Project Aura agent assistant. Be concise, accurate, and technical."
        },
        {
          role: "user",
          content: nextHistory.join("\n")
        }
      ]
    })) as { response?: string };

    const reply = result.response ?? "";
    await this.ctx.storage.put("history", [...nextHistory, `Assistant: ${reply}`].slice(-10));
    return reply;
  }
}

function getCorsHeaders(origin: string | null): HeadersInit {
  const allowed = origin === "https://powerdreams.top" ? origin : "*";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const corsHeaders = getCorsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return new Response(JSON.stringify({ ok: true, service: "my-agent" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }

    if (request.method === "GET" && url.pathname === "/api/history") {
      const sessionName = (url.searchParams.get("session") || "default").trim();
      const id = env.ASSISTANT.idFromName(sessionName);
      const stub = env.ASSISTANT.get(id);
      const history = await stub.getHistory();

      return new Response(JSON.stringify({ ok: true, session: sessionName, history }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }

    if (request.method === "POST" && url.pathname === "/api/ai") {
      const rawBody: unknown = await request.json().catch(() => ({}));
      const body = (typeof rawBody === "object" && rawBody !== null ? rawBody : {}) as AiRequestBody;
      const prompt = (typeof body.prompt === "string" && body.prompt.trim()
        ? body.prompt
        : "What is the origin of the phrase 'Hello, World'?"
      ).trim();
      const sessionName = (typeof body.session === "string" && body.session.trim()
        ? body.session
        : "default"
      ).trim();

      const id = env.ASSISTANT.idFromName(sessionName);
      const stub = env.ASSISTANT.get(id);
      const reply = await stub.chat(prompt);

      return new Response(JSON.stringify({ ok: true, session: sessionName, reply }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }

    return new Response(JSON.stringify({ error: "Not found" }), {
      status: 404,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
} satisfies ExportedHandler<Env>;
