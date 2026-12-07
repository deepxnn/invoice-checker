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

## 7 Dec 2026 – Step 3b: Duplicate detection

- Goal: catch an invoice that may already have been submitted (the brief's "one invoice was paid twice").
- Added three dependencies: `drizzle-orm` 0.45 and `@neondatabase/serverless` 1.2, plus `drizzle-kit` 0.31 as a dev dependency. Followed Drizzle's [Neon get-started guide](https://orm.drizzle.team/docs/get-started/neon-new) and [Neon connection page](https://orm.drizzle.team/docs/connect-neon). Two deliberate differences from the guide:
  - The guide installs the `@rc` (1.0 release-candidate) builds. We use the current stable releases.
  - The guide also adds `dotenv` and `tsx`. We don't need them: `drizzle.config.ts` uses Node's built-in `process.loadEnvFile(".env.local")`, and the clear script is plain JavaScript run with `node --env-file-if-exists=.env.local`.
- Driver: `drizzle-orm/neon-http`. The guide recommends HTTP for single, non-interactive queries, which is all we run. The client is created lazily, so a missing `DATABASE_URL` disables the duplicate check instead of breaking the build.
- `src/db/schema.ts`: an `invoices` table, one row per successfully extracted upload. Totals are stored in whole cents, the invoice date as a plain `date` (so it can't shift across time zones), and `uploaded_at` with a time zone. There are indexes on `vendor_key` and `file_hash`, the two columns the lookup searches.
- `src/lib/normalise.ts`: `vendorKey` and `invoiceNumberKey` lowercase the value and keep only letters and digits, so "INV-0042" = "inv 0042". Nothing cleverer: "INV-42" ≠ "INV-0042" and "Ltd" ≠ "Limited". A value that's empty after cleaning becomes null, so two invoices with no number never "match".
- `src/lib/duplicate-check.ts`: `checkDuplicates(current, past, timeZone)` is a pure function that returns a normal check (`duplicates`, "Possible duplicate"). It flags for review if an earlier upload has (a) the same file (SHA-256), (b) the same vendor and invoice number, or (c) the same vendor, total and invoice date. The reason names the rule and the earlier upload, e.g. "Same vendor and invoice number as an invoice uploaded on 7 Dec 2026 at 15:40 (INV-0042, 4,900.00)." Several matches are listed oldest first. Each earlier upload is listed once, under the strongest rule it matches (file, then number, then total and date), because an identical file nearly always matches all three.
- `POST /api/extract`: after extraction it hashes the file, loads only past rows with the same file hash or vendor key, runs the duplicate check alongside the other checks, then saves the new row, even if it's flagged. The saved `overall_result` includes the duplicate check.
- If the database is missing or unreachable, the request still succeeds. The duplicate check shows "not checked" ("Couldn't reach the history of past uploads, so duplicates were not checked."), and the server logs one short line with the error type only, never the driver's message, which can contain the connection string. After a failed lookup the save is skipped, to avoid a second wait on a database that just failed.
- The lookup times out after 5 seconds and is then treated like any other database error ("not checked"). Drizzle's Neon HTTP driver has no per-query timeout, so `src/lib/with-timeout.ts` races the query against a timer. The abandoned query is only a read, so it's left to finish in the background.
- Upload times in reasons are always written in UTC and labelled, e.g. "7 Dec 2026 at 10:10 UTC". The council's time zone isn't known, so a time without a label could mislead the clerk.
- Scripts: `npm run db:push` creates or updates the table. `npm run db:clear` deletes every saved upload, to reset test data. There's no delete button in the UI.
- Tests: `src/lib/normalise.test.ts` (4), `src/lib/duplicate-check.test.ts` (10) and `src/lib/with-timeout.test.ts` (3). 38 tests in total, all passing.
- `npm run db:push` reports no changes against Neon, so the `invoices` table exists and matches the schema.

## 7 Dec 2026 – Model fallback

- Uploads were failing with "The AI service is busy" every time. A single test call showed `gemini-3.6-flash` returning **503 UNAVAILABLE** ("This model is currently experiencing high demand"). That's Google overloaded, not our quota (that would be 429), and `gemini-3.8-flash` gave the same 503. `gemini-3.5-flash-lite`, which is stable and on the free tier with PDF/image input and structured output, answered normally ([models](https://aistudio.google.com/docs/models), [pricing](https://aistudio.google.com/docs/pricing)).
- The main model stays `gemini-3.6-flash`. If it fails with 503, 504 or a timeout, we make exactly one call to `gemini-3.5-flash-lite` (`GEMINI_FALLBACK_MODEL` in `src/lib/gemini.ts`). No other retries. Other 4xx errors don't fall back, because a bad request would fail again. At first 429 didn't fall back either, on the untested assumption that our quota is shared across models. That was changed the same day (see "429 falls back too" below).
- The decision is a pure function, `isOverloadedOrTimedOut` in `src/lib/model-fallback.ts`. The SDK enforces its timeout by aborting its own request, which shows up as `AbortError`, so that counts as a timeout too.
- Per-call timeout lowered from 60 to 30 seconds, so the worst case (main times out, then the backup) is about a minute.
- The API response now includes `model: { name, usedFallback }`. The results show "Read by: gemini-3.6-flash", or "Read by: gemini-3.5-flash-lite (backup — main model was busy)".
- Separate messages for the clerk: 429 → "We've reached the AI service's usage limit. Please try again later." If both models are overloaded (503/504) or time out → "Google's AI service is overloaded right now. Please try again in a few minutes."
- Tests: `src/lib/model-fallback.test.ts` (6) covers 503, 504, timeout, 429, 400 and success, with no real API calls. 44 tests in total, all passing.
- Real test of the backup model: with the fallback forced temporarily (since removed), it read both samples, `sample-invoice-clean.pdf` (Brightline, INV-2026-0417, 4,190.40) and `sample-invoice-image.png` (Greenway, GGM-1182, 3,339.00), with every field correct, and all checks passed. Each took 2–4 seconds. Both uploads were saved to the duplicate history.

## 7 Dec 2026 – Step 4: Results screen

- Goal: make the result clear to a non-technical clerk. No new features beyond the brief's list, and no new dependencies.
- Banner at the top of the results: "Looks fine" (green) with "All checks passed. A person still makes the final approval decision.", or "Needs review" (amber) with "N things need a human look before approval" and every review reason listed in the banner. The words "Approved" and "Rejected" are never used. If some checks couldn't run, the green banner adds one line saying so, because "All checks passed" alone would hide that.
- "Read by: <model>" (with the backup note) sits as a small muted line under the banner.
- Side by side on wide screens (stacked on narrow ones): on the left, a preview of the uploaded file from a local object URL (`<object>` for PDFs, `<img>` for images). The file isn't uploaded again or stored. The URL is released when the file is replaced or cleared. On the right, the extracted data, then the checks.
- Field highlighting: fields involved in a "review" check get an amber border and a "Check this" label. Missing values in those fields show "Not found" in amber. Missing values that no check flags (for example no tax) stay grey. The rules live in one object, `FIELDS_FLAGGED_BY_CHECK` in `src/app/results.tsx`, keyed by check id. To highlight exactly the lines the line-maths check flags, `lineMathsWrong` is now exported from `src/lib/trust-checks.ts` and used by both the check and the screen.
- Each date shows as one field: the date as we read it, with "printed as …" beneath, so the clerk can spot a day/month swap. A printed date that couldn't be read shows the printed text and "couldn't be read as a clear date".
- Checks are grouped under "Needs review", "Not checked" and "Passed". Each group has a heading and an icon (⚠, –, ✓) as well as a colour. Empty groups are hidden.
- Loading: "Reading the invoice… this can take up to a minute." The file picker and button are disabled while waiting.
- File picker: the white-on-white button came from the OS dark mode turning the text light. The real input is now visually hidden behind a readable "Choose file" button, with the chosen file name (or "No file chosen") beside it.
- "Check another invoice" at the end of the results clears the file, the results and the preview.
- Theme: one light theme (very light grey page, white panels, dark text). The dark-mode CSS was removed, and `color-scheme: light` keeps the browser's own controls light. The page is wider (`max-w-6xl`) to fit two columns. The upload form stays narrow.
- Tests, lint and build pass (44 tests). The screen hasn't been checked in a browser yet.

## 7 Dec 2026 – 429 falls back too

- Uploads started failing with 429 on `gemini-3.6-flash`. The earlier reason for not falling back on 429 ("our quota is shared across models") was an assumption, not something we had checked.
- What Google's [rate-limit docs](https://aistudio.google.com/docs/rate-limits) actually say: "Rate limits are applied per project, not per API key" and "Limits vary depending on the specific model being used". They don't say whether models share a limit. The per-model numbers are only shown inside AI Studio.
- One test call to `gemini-3.6-flash` afterwards returned 200, so there was no 429 to inspect. Daily (RPD) quotas only reset at midnight Pacific time, so the earlier 429 was probably a per-minute limit. That's an inference, not confirmed.
- Change: a 429 on the main model now tries the backup once, the same as 503, 504 and timeouts. This is safe either way. If limits are per model, the backup helps. If they're shared, the backup also returns 429 quickly and the clerk sees the usage-limit message. 400 and other 4xx errors still don't fall back.
- The clerk's message comes from the backup's error: the usage-limit message only if the backup also returned 429, and the overloaded message if it was overloaded or timed out.
- "Read by" note for the backup is now "(backup — main model was busy or at its usage limit)".
- Every 429, from either model, logs one server line with the quota Google names (metric, quota id, dimensions such as model, limit) and the retry delay, e.g. `[extract] 429 from gemini-3.6-flash: quota: …/generate_content_free_tier_requests (GenerateRequestsPerMinutePerProjectPerModel-FreeTier, model=gemini-3.6-flash, limit 10); retry after 33s.` The line is built only from those fields, never the raw message, so no key or invoice data is logged. The next real 429 should show whether the limit was per minute or per day, and per model or shared.
- Code: `shouldTryBackup`, `isUsageLimit` and `quotaSummary` in `src/lib/model-fallback.ts`. The fallback tests now expect 429 to fall back, and new tests cover the quota summary. 50 tests in total, all passing.

## 7 Dec 2026 – Step 5: Testing

Manual testing with sample invoices found five problems. Each one below says what the test showed, what was wrong, and what we changed.

**1. Ambiguous dates were left to the AI**
- Test: `gemini-3.5-flash-lite` read the printed date "03/04/2026" as 2026-04-03, even though the instructions say to return null for ambiguous dates. The date check passed it.
- What was wrong: the check only flagged dates the AI had returned as null, so in practice the AI decided whether a date was ambiguous. That breaks the project rule that our code decides what to trust.
- Change: our code now decides. A printed date (invoice or due) of the form day/month/year, in either order, is flagged for review whatever the AI converted it to, if its first two numbers are both 12 or under and different. Example reason: 'Invoice date is printed as "03/04/2026". It was read as 3 Apr 2026, but it could also mean 4 Mar 2026. Please confirm.' If the AI returned null, the reason still names both meanings. The results screen highlights that date. 25/04/2026 (only one reading) and 04/04/2026 (same either way) are not flagged.

**2. Discount rows**
- Test: the AI listed "Municipal discount (10%) -249.00" as a line item, against our instruction. It was right to: without that row, the line items don't add up to the subtotal.
- What was wrong: our instruction told the AI to leave discounts out of the line items.
- Change: the extraction instructions and the schema description now say discount and credit rows are line items with a negative amount. Subtotal, tax and total rows are still not line items.

**3. A due date flagged twice**
- Test: "Due on receipt" appeared under both "Due date and currency" and "Dates read reliably".
- What was wrong: the due date didn't follow the rule we already use for the invoice date, where a date that's printed but can't be converted is flagged in one place only.
- Change: the same rule now applies to the due date. "Due date and currency" counts a printed due date as present, and only "Dates read reliably" flags it. Its pass reason quotes the printed text, e.g. 'Due date ("Due on receipt") and currency (GBP) were both found.'

**4. Duplicate highlighting didn't match the rule that fired**
- What was wrong: a possible duplicate always highlighted vendor and invoice number, even when the match was on vendor, total and date.
- Change: the duplicate check now records which rule fired (an optional `rules` list on the check). Same file, or same vendor and invoice number, highlights vendor and invoice number. Same vendor, total and invoice date highlights vendor, invoice date and total.

**5. The duplicate pass reason overstated what was checked**
- What was wrong: when no vendor or invoice number was extracted, the pass reason still said nothing matched "this vendor and invoice number", although only the file could have been compared.
- Change: when only the identical-file rule could have matched, the pass reason is "Only checked for an identical file, because no vendor or invoice number was found." That's when there's no vendor, or no invoice number and no total and date to match on.

Tests: 10 new. The trust-check tests cover an ambiguous date the AI converted (flagged), one it left as null (flagged once), 25/04/2026 and 04/04/2026 (not flagged), a month-first conversion, and "Due on receipt" flagged once. The duplicate tests cover which rule fired and the file-only pass reason. 60 tests in total, all passing. Lint and build pass.

- Deploy prep: set `maxDuration = 90` on /api/extract (worst case 30 s main + 30 s backup + DB, under Vercel Hobby's 300 s max); 4 MB upload cap is below Vercel's 4.5 MB request body limit.

- Design polish (visual only): header and footer, drag-and-drop upload card, white cards with soft borders, larger banner status and invoice total, tabular right-aligned money columns. No changes to extraction, checks or API.
