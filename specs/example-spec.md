# Spec: URL Shortener API

Build a small REST API for shortening URLs.

## Stack
- TypeScript + Node, using the built-in `node:http` module (no Express).
- In-memory storage (a Map) — no external database.
- Vitest for tests.

## Endpoints
- `POST /shorten` — body `{ "url": string }` → returns `{ "code": string, "shortUrl": string }`.
  - Validate the URL; reject invalid ones with 400.
  - `code` is a 6-char base62 string.
- `GET /:code` — 302 redirect to the original URL, or 404 if unknown.
- `GET /health` — returns `{ "status": "ok" }`.

## Requirements
- Clean separation: a storage module, a code-generator module, the HTTP server, and tests.
- `npm test` runs the Vitest suite.
- `npm run typecheck` passes with strict mode.
- Include a README with run instructions.
