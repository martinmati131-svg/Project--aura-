import { NextRequest, NextResponse } from "next/server";

const LLM_BASE_URL = process.env.LLM_BASE_URL || "http://127.0.0.1:11434/v1";
const LLM_API_KEY = process.env.LLM_API_KEY || "ollama";
const LLM_MODEL = process.env.LLM_MODEL || "qwen3";
const INTERNAL_APP_URL = process.env.INTERNAL_APP_URL || "http://127.0.0.1:3000";
const ROS2_BRIDGE_URL = process.env.ROS2_BRIDGE_URL || "http://127.0.0.1:8081";
const ROS2_BRIDGE_TOKEN = process.env.ROS2_BRIDGE_TOKEN || "";

interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

const AURA_TOOLS = [
  {
    type: "function",
    function: {
      name: "list_cloud_files",
      description: "List files in an AURA Cloud storage folder",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Folder path inside AURA Cloud (empty string for root)",
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_actuator_command",
      description: "Send a safe control command to the AURA Raspberry Pi 5 ROS 2 bridge",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            enum: ["estop", "calibrate", "jog", "status"],
          },
          axis: { type: "string" },
          steps: { type: "number" },
        },
        required: ["command"],
      },
    },
  },
];

async function executeToolCall(toolCall: ToolCall): Promise<string> {
  const fnName = toolCall.function.name;
  let args: Record<string, unknown> = {};

  try {
    args = toolCall.function.arguments ? JSON.parse(toolCall.function.arguments) : {};
  } catch {
    return JSON.stringify({ error: "Invalid JSON arguments from model" });
  }

  if (fnName === "list_cloud_files") {
    const folderPath = typeof args.path === "string" ? args.path : "";
    const res = await fetch(
      `${INTERNAL_APP_URL.replace(/\/+$/, "")}/api/files?path=${encodeURIComponent(folderPath)}`,
      { cache: "no-store" }
    );
    const payload = await res.text();
    return JSON.stringify({ status: res.status, body: payload });
  }

  if (fnName === "send_actuator_command") {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (ROS2_BRIDGE_TOKEN) {
      headers.Authorization = `Bearer ${ROS2_BRIDGE_TOKEN}`;
    }

    const res = await fetch(`${ROS2_BRIDGE_URL.replace(/\/+$/, "")}/command`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        command: args.command,
        axis: args.axis ?? null,
        steps: args.steps ?? null,
      }),
    });
    const payload = await res.text();
    return JSON.stringify({ status: res.status, body: payload });
  }

  return JSON.stringify({ error: `Unknown tool: ${fnName}` });
}

async function callLlm(messages: ChatMessage[]) {
  const upstream = await fetch(`${LLM_BASE_URL.replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages,
      tools: AURA_TOOLS,
      stream: false,
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text();
    throw new Error(`LLM upstream error (${upstream.status}): ${errText}`);
  }

  return upstream.json();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const incoming = Array.isArray(body?.messages) ? (body.messages as ChatMessage[]) : [];

    if (incoming.length === 0) {
      return NextResponse.json(
        { error: "Request body must include a non-empty 'messages' array" },
        { status: 400 }
      );
    }

    const conversation: ChatMessage[] = [
      {
        role: "system",
        content:
          "You are AURA, an edge-AI and robotics assistant. Use tools when inspecting cloud files or checking/controlling Raspberry Pi 5 ROS 2 hardware.",
      },
      ...incoming,
    ];

    const maxSteps = 4;
    for (let step = 0; step < maxSteps; step++) {
      const completion = await callLlm(conversation);
      const choice = completion?.choices?.[0];
      const assistantMsg = choice?.message as ChatMessage | undefined;

      if (!assistantMsg) {
        return NextResponse.json({ error: "Empty completion from LLM" }, { status: 502 });
      }

      conversation.push({
        role: "assistant",
        content: assistantMsg.content ?? null,
        tool_calls: assistantMsg.tool_calls,
      });

      const toolCalls = assistantMsg.tool_calls ?? [];
      if (toolCalls.length === 0) {
        return NextResponse.json({
          reply: assistantMsg.content ?? "",
          message: assistantMsg,
          steps: step + 1,
        });
      }

      for (const tc of toolCalls) {
        const resultStr = await executeToolCall(tc);
        conversation.push({
          role: "tool",
          tool_call_id: tc.id,
          name: tc.function.name,
          content: resultStr,
        });
      }
    }

    return NextResponse.json(
      { error: "Tool-calling loop reached max steps without a final response" },
      { status: 504 }
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? (err.cause as { message?: string } | undefined)?.message || err.message
        : "Agent request failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
