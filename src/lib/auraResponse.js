export function extractTextFromChunk(payload) {
  if (!payload || typeof payload !== "object") return "";

  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  const delta = choice?.delta || choice?.message || null;

  if (delta) {
    if (typeof delta.content === "string" && delta.content.length > 0) {
      return delta.content;
    }
    if (typeof delta.reasoning_content === "string" && delta.reasoning_content.length > 0) {
      return delta.reasoning_content;
    }
    if (typeof delta.reasoning === "string" && delta.reasoning.length > 0) {
      return delta.reasoning;
    }
  }

  if (typeof payload.response === "string") return payload.response;
  if (typeof payload.reply === "string") return payload.reply;
  if (typeof payload.message === "string") return payload.message;
  return "";
}

export async function readAuraChatResponse(res, { onDelta } = {}) {
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(errText || `HTTP ${res.status}`);
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();

  if (!contentType.includes("text/event-stream") || !res.body) {
    const data = await res.json();
    const text = extractTextFromChunk(data);
    if (onDelta && text) onDelta(text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const rawData = line.slice(5).trim();
      if (!rawData || rawData === "[DONE]") continue;

      try {
        const parsed = JSON.parse(rawData);
        const piece = extractTextFromChunk(parsed);
        if (piece) {
          fullText += piece;
          if (onDelta) onDelta(piece);
        }
      } catch {
        fullText += rawData;
        if (onDelta) onDelta(rawData);
      }
    }
  }

  return fullText;
}
