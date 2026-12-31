# Project AURA — Architecture

## Tech Stack
- **Frontend / Docs:** Static HTML + JS hosted on GitHub Pages (`powerdreams.top`), proxied via Cloudflare DNS.
- **Backend API:** Cloudflare Worker (`aura.powerdreams.top`) using Workers AI (`@cf/zai-org/glm-4.7-flash` + opt-in Mistral LoRA).
- **Database:** Cloudflare D1 (`Aura_db`, SQLite) with `PRAGMA foreign_keys = ON`.
- **Storage:** Cloudflare R2 (referenced via `attachments.r2_key`).
- **Content Feed:** Blogger JSONP endpoint (`auraintelligence1.blogspot.com/feeds/posts/default?alt=json-in-script`).

## Data Flow & Deployment
- **Browser → Worker:** SSE streaming for chat; teed stream persists conversation/message state and `usage_events` to D1.
- **Deployment Boundary:** Local edits/git happen in Termux (ARM64). Remote `wrangler deploy` and `wrangler d1 migrations apply` run from x86_64 environments (GitHub Actions / Google Colab).
- **Security:** Cloudflare Bot Fight Mode / Security Events monitoring for automated crawlers on `powerdreams.top` (test Worker API routes after toggling).
