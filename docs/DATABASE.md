# Project AURA — Database Schema (`Aura_db`)

Reconciled via `aura-d1-schema-reconciliation` (`0003_reconcile_aura.sql`, `0003_reconcile_aura_down.sql`, `0004_reconcile_aura_rollforward.sql`).

## Conventions
- All timestamps (`created_at`, `updated_at`) are `INTEGER NOT NULL DEFAULT (unixepoch())`.
- Foreign keys require `PRAGMA foreign_keys = ON;`.
- Base tables referenced: `conversations(id)` (`TEXT`), `messages(id)` (`INTEGER`).

## Reconciled Tables
- **`users`**: `id` (`TEXT` PK), `email` (`TEXT UNIQUE`), `display_name`, `handle` (`TEXT UNIQUE`), `created_at`, `updated_at`.
- **`user_settings`**: `user_id` (`TEXT` PK, FK → `users.id` CASCADE), `default_model` (`'@cf/zai-org/glm-4.7-flash'`), `system_prompt`, `temperature` (`REAL` default `0.7`), `use_mistral_lora` (`0`/`1`), `preferences_json` (`'{}'`), `updated_at`.
- **`usage_events`**: `id` (`INTEGER` PK AUTOINCREMENT), `user_id` / `conversation_id` / `message_id` (all `ON DELETE SET NULL`), `model`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `neurons` (`REAL`), `is_estimated` (`0`/`1`), `created_at`.
- **`attachments`**: `id` (`TEXT` PK), `user_id` / `message_id` / `conversation_id` (all `ON DELETE CASCADE`), `r2_key` (`TEXT NOT NULL`), `filename`, `mime_type`, `size_bytes`, `created_at`.

## Indexes
- `idx_users_email`
- `idx_usage_events_conversation`, `idx_usage_events_created`, `idx_usage_events_user_created`
- `idx_attachments_message`, `idx_attachments_conversation`, `idx_attachments_conversation_created`, `idx_attachments_user`
