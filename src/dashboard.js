import { json, q } from "./lib.js";

export async function logTelemetry(env, { endpoint, statusCode, latencyMs, errorCode = null, origin = null }) {
  if (!(env?.Aura_db || env?.DB)) return;
  try {
    await (env.Aura_db || env.DB).prepare(
      `INSERT INTO telemetry_events (endpoint, status_code, latency_ms, error_code, origin, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(endpoint, statusCode, Math.round(latencyMs), errorCode, origin, Math.floor(Date.now() / 1000))
      .run();
  } catch (err) {
    console.error("telemetry write failed:", err?.message || err);
  }
}

export async function handleGetTelemetrySummary(req, env) {
  if (!(env?.Aura_db || env?.DB)) {
    return json({ error: "D1 binding DB missing" }, 500, req, env);
  }

  const since24h = Math.floor(Date.now() / 1000) - 86400;

  const stats = await (env.Aura_db || env.DB).prepare(
    `SELECT
       COUNT(*) AS total_requests,
       SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) AS error_count,
       SUM(CASE WHEN error_code = 'ai_timeout' THEN 1 ELSE 0 END) AS timeout_count,
       AVG(latency_ms) AS avg_latency_ms
     FROM telemetry_events
     WHERE created_at >= ?`
  )
    .bind(since24h)
    .first();

  const { results: recentErrors } = await (env.Aura_db || env.DB).prepare(
    `SELECT endpoint, status_code, latency_ms, error_code, origin, created_at
     FROM telemetry_events
     WHERE status_code >= 400
     ORDER BY created_at DESC
     LIMIT 10`
  ).all();

  let totalConversations = 0;
  try {
    const row = await q(env, "SELECT COUNT(*) AS total_conversations FROM conversations").first();
    totalConversations = row?.total_conversations ?? 0;
  } catch (_) {
    totalConversations = 0;
  }

  return json(
    {
      window: "24h",
      total_conversations: totalConversations,
      total_requests: stats?.total_requests ?? 0,
      error_count: stats?.error_count ?? 0,
      timeout_count: stats?.timeout_count ?? 0,
      avg_latency_ms: Math.round(stats?.avg_latency_ms ?? 0),
      recent_errors: recentErrors || [],
    },
    200,
    req,
    env
  );
}
