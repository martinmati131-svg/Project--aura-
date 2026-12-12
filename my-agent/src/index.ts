import { DurableObject } from "cloudflare:workers";

export interface Env {
  AI: Ai;
  ASSISTANT: DurableObjectNamespace<Assistant>;
}

interface AiResponse {
  response?: string;
}

export class Assistant extends DurableObject<Env> {
  async getHistory(): Promise<string[]> {
    return (await this.ctx.storage.get<string[]>("history")) ?? [];
  }

  async chat(prompt: string): Promise<{ reply: string; history: string[] }> {
    const history = await this.getHistory();
    const messages = [
      {
        role: "system",
        content: "You are a concise, helpful engineering assistant for Project Aura.",
      },
      ...history.map((entry, idx) => ({
        role: idx % 2 === 0 ? "user" : "assistant",
        content: entry,
      })),
      { role: "user", content: prompt },
    ];

    const result = (await this.env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
      messages,
    })) as AiResponse;

    const reply = (result.response ?? "").trim() || "No response generated.";
    const nextHistory = [...history, prompt, reply].slice(-10);
    await this.ctx.storage.put("history", nextHistory);

    return { reply, history: nextHistory };
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return Response.json({ ok: true, service: "my-agent" });
    }

    const session = url.searchParams.get("session") || "default";
    const id = env.ASSISTANT.idFromName(session);
    const stub = env.ASSISTANT.get(id);

    if (url.pathname === "/api/history" && request.method === "GET") {
      const history = await stub.getHistory();
      return Response.json({ session, history });
    }

    if (url.pathname === "/api/ai" && request.method === "POST") {
      let body: { session?: string; prompt?: string };
      try {
        body = (await request.json()) as { session?: string; prompt?: string };
      } catch {
        return Response.json({ error: "Invalid JSON body" }, { status: 400 });
      }

      const prompt = (body.prompt ?? "").trim();
      if (!prompt) {
        return Response.json({ error: "Missing prompt" }, { status: 400 });
      }

      const targetSession = (body.session ?? session).trim() || "default";
      const targetStub = env.ASSISTANT.get(env.ASSISTANT.idFromName(targetSession));
      const data = await targetStub.chat(prompt);

      return Response.json({ session: targetSession, ...data });
    }

    return new Response("Not found", { status: 404 });
  },
};
