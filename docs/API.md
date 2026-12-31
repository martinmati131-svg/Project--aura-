# Project AURA — API Specification

## Base URL
- Production: `https://aura.powerdreams.top`

## Endpoints
- **`GET /health`** — Returns Worker health status.
- **`POST /chat`** (or streaming route) — Streams Workers AI responses via SSE; persists messages and writes `usage_events` (`prompt_tokens`, `completion_tokens`, `total_tokens`, `is_estimated`).
- **`DELETE /chat/:id`** — Deletes a conversation by `id` (cascades to `attachments` and nulls `usage_events.conversation_id` when foreign keys are enabled).

## Conventions
- Convert `INTEGER` Unix epoch seconds from D1 to ISO-8601 strings (`new Date(ts * 1000).toISOString()`) in JSON responses where needed.
- Always align SQL columns with `conversation_id`, `message_id`, and `r2_key`.
