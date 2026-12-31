# Project AURA — Product Requirements Document

## Problem & Value Proposition
Project AURA provides a lightweight, browser-accessible AI chat and edge-AI telemetry control plane backed by Cloudflare Workers, Workers AI, and Cloudflare D1.

## Target Users & Core Journeys
- **Operator / Developer:** Monitors API health (`/health`), manages conversations, adjusts model/LoRA settings, and reads live technical updates from Aura Intelligence (`auraintelligence1.blogspot.com`).
- **API Client:** Streams AI responses over SSE, persists messages, logs token usage, and manages chat attachments.

## Features & Requirements
- **Chat & Streaming:** Real-time SSE streaming backed by `@cf/zai-org/glm-4.7-flash` with optional Mistral LoRA toggle.
- **Conversation Management:** Create, read, and delete conversations (`DELETE /chat/:id`) with cascading D1 cleanup.
- **User Settings & Usage Tracking:** Per-user defaults, prompt overrides, temperature, and token/neuron accounting.
- **Attachments:** Metadata stored in D1 linked to R2 object keys (`r2_key`).
- **Docs & Feed:** Static landing (`powerdreams.top`) and standalone HTML docs (`powerdreams.top/doc.html`) embedding the Blogger JSONP feed.

## Out of Scope (MVP)
- Custom `doc.powerdreams.top` subdomain (replaced by `powerdreams.top/doc.html`).
- Running `wrangler`/`workerd` natively on Android ARM64 Termux.
