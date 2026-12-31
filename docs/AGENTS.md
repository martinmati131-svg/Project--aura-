# Project AURA — AI Agent Workflows

## Active Agents / Roles
- **Chat Inference Agent (`aura-worker`)**
  - **Model:** `@cf/zai-org/glm-4.7-flash` (default) or Mistral LoRA when `user_settings.use_mistral_lora = 1`.
  - **Trigger:** Incoming chat request.
  - **Memory / Context:** Reads conversation history from D1 `conversations` / `messages` and user overrides from `user_settings`.
  - **Observability:** Logs token usage (`usage_events`) and flags 504 timeouts as `ai_timeout`.
  - **Guardrails:** Never expose embedded repo tokens or secrets in logs/responses.
