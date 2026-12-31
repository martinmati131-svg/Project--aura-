# Project AURA — Design System & UX

## Visual Direction
- Technical, high-contrast dark theme matching the AURA control center and developer tooling.
- Minimal layout prioritizing readability, live status clarity, and mobile usability (including Termux/Android viewports).

## Pages & Layout
- **`/` (`index.html`):** Control center overview, navigation links, API health indicator, and live Blogger JSONP feed (`#aura-blog`).
- **`/doc.html`:** Standalone HTML documentation page with live Blogger JSONP feed (avoids GitHub Markdown `<script>` stripping).

## States
- **Loading:** Inline "Loading latest posts…" placeholder before JSONP callback fires.
- **Empty / Error:** Fallback link pointing directly to `https://auraintelligence1.blogspot.com`.
