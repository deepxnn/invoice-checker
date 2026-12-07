# Development log

## 6 Dec 2026 – Step 1: Project setup

- Created a Next.js app (App Router, TypeScript, Tailwind, ESLint, `src/` folder, `@/*` import alias, npm) with `create-next-app`.
- Set `.gitignore` to ignore `.env`, `.env.local` and all `.env*.local` files, with an exception so `.env.example` can be committed.
- Added `.env.local` with a placeholder Gemini key (not committed) and `.env.example` (committed) showing which variable is needed.
- Added a test route at `/api/health` that reports whether the Gemini key is loaded, without ever returning or logging the key.
- Replaced the default home page with a simple placeholder and removed the demo images from `public/`.
- Added `CLAUDE.md` with the project rules (AI extracts, our code decides, a human approves; key stays server-side).
- Ran `git init`. Nothing committed yet.

## 7 Dec 2026 – Step 2: Upload and AI extraction

- Added two dependencies: `@google/genai` (Google's current Gemini SDK, which replaces `@google/generative-ai`) and `zod`.
- Model: `gemini-3.6-flash`. It's a stable release on the free tier, reads PDFs and images, and supports structured JSON output ([model page](https://aistudio.google.com/docs/models/gemini-3.6-flash)). The name lives in one constant in `src/lib/gemini.ts`.
- First choice was the newer `gemini-3.8-flash`, but it returned 503 "high demand" on every call during testing today. A model that always fails is no use to a clerk, so we switched to 3.6 for reliability.
- `src/lib/gemini.ts`: server-only Gemini client. It reads `GEMINI_API_KEY` and fails with a clear error if the key is missing. The key is never logged.
- `src/lib/invoice-schema.ts`: Zod schema for the extracted invoice. Gemini's response schema is generated from it with `z.toJSONSchema`, so the two can't drift apart. If `invoiceDate` or `dueDate` isn't a real YYYY-MM-DD date (e.g. 2026-02-30), it becomes null and the rest of the extraction is kept. The `*Raw` value still shows what was printed, and Step 3 will flag it.
- `src/lib/extract-invoice.ts`: sends the file to Gemini as inline data at temperature 0, with instructions to copy only what's printed, use null when unsure, and never calculate totals. The reply is validated with Zod, and anything invalid is rejected outright.
- `POST /api/extract`: accepts one file (PDF, PNG, JPG or WEBP, max 4 MB) and returns `{ invoice }`. It returns plain error messages, including a specific "busy" message when Gemini is rate-limited (429) or overloaded (503).
- The Gemini client has a 60-second timeout and no automatic retries. By default the SDK retries up to 5 times with long waits, which left the page stuck on "Reading invoice…" for minutes.
- Home page: file picker, "Check invoice" button, loading and error states, and simple tables for the extracted fields, line items and totals. Missing values show as "Not found".
- Tested on `gemini-3.6-flash` with a sample PDF and a sample PNG, both returning 200 in about 5 seconds. In the PDF, an ambiguous date (03/04/2026) came back as null and a wrong printed total was copied unchanged. In the PNG, the dates were converted correctly and the currency was read as USD from the `$` symbol.
- No trust checks, flags or database yet.
