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

## 7 Dec 2026 – Step 3a: Trust checks

- Added one dev dependency: `vitest`, pinned to version 4. Version 5 needs `@types/node` 22 or later, and this project uses `^20`. Version 4 works with Node 20 types, so no other package had to change.
- `src/lib/trust-checks.ts`: `runTrustChecks(invoice, today)` is a pure function with no AI, network or database. It returns `overall` ("looks_fine" only if every check passes, otherwise "needs_review") and a list of checks. Each check has a plain-English reason, including when it passes. Nothing is ever rejected; checks only flag.
- Checks: required details present; due date and currency present; dates read reliably (quotes the printed text and spells out both meanings when day and month could be swapped); quantity × unit price = amount for each line; line items add up to the subtotal; subtotal + tax = total (uses the line-item sum when there's no subtotal, and says so when it treats missing tax as 0); invoice date isn't in the future and due date isn't before the invoice date; total is above zero.
- All money comparisons use whole cents (`Math.round(x * 100)`), so amounts like 0.1 + 0.2 still match 0.30. Reasons show money with 2 decimals and thousands separators.
- A check whose values are missing isn't hidden. It gets a third status, "not_checked", with a reason such as "Not checked: no subtotal on the invoice." These are shown in neutral grey and don't affect the overall result, so the clerk can see what we couldn't verify. One exception: if there's a subtotal but a line has no amount, that's flagged for review, because the subtotal can't be confirmed.
- An invoice date that was printed but couldn't be converted is flagged only by the date check. The required-fields check lists the invoice date as missing only when nothing was printed, so the same problem isn't flagged twice.
- The invoice date counts as "in the future" only if it's more than 1 day after the server's date. The server runs in UTC, and the council or supplier may already be on the next day.
- The per-line check (quantity × unit price = amount) allows a 0.01 difference, because suppliers round each line. The subtotal and total checks stay exact to the cent.
- `src/lib/trust-checks.test.ts`: 21 vitest tests. `npm test` runs them once (`vitest run`).
- Known Windows quirk: if the terminal's working directory starts with a lowercase drive letter (`d:\...`), vitest fails with "Cannot read properties of undefined (reading 'config')". Running from `D:\...` works.
- `POST /api/extract` now returns `{ invoice, checks }`. The checks run on the server after extraction, using the server's local date as "today". The AI never sees the results.
- Home page: under the extracted data, a plain "Checks" list shows "Looks fine" or "Needs review", then each check with its status and reason. Checks are listed in this order: needs review, then not checked, then passed. Step 4 will design the real results screen.
