# Verification log

How I checked the tool works, what it got wrong, and what I changed.

## How I tested

- **Test invoices:** 9 uploads using fictional invoices I made for testing, from clean to messy. Each one was designed to test something specific. Before uploading, I wrote down what the tool *should* do for each one.
- **Field-by-field comparison:** for every upload I compared what the AI read on screen against the actual invoice: vendor, number, both dates, currency, every line, subtotal, tax and total.
- **Order:** I cleared the upload history first, then uploaded in a fixed order, so the duplicate tests had the right earlier uploads to match against.
- **Unit tests:** 60 automated tests (Vitest) for my own logic: trust checks, duplicate rules, name matching, the backup model decision and the database timeout. These don't call the AI. I ran them myself with `npm test`.
- **Live check:** after deploying, I repeated a few tests on the live site.

**Which model read the invoices:** during this test run, the main model (`gemini-3.6-flash`) was overloaded or at its limit the whole time, so every test invoice was read by the backup model (`gemini-3.5-flash-lite`). That's useful in a way: it's the weaker model, and the checks still caught what they needed to. Earlier, during development, the main model had handled the clean samples and a wrong-total invoice correctly.

---

## Results

### Round 1: first run (7 Dec 2026)

| # | Invoice | What it tests | What should happen | What happened | Right? |
|---|---|---|---|---|---|
| 00 | Clean invoice (Brightline Office Supplies) | Normal, correct invoice | Looks fine | Looks fine, every field correct | ✅ |
| 01 | Harbor Electrical | Total has two digits swapped: should be 4,301.40, printed 4,310.40 | Needs review, total flagged | Flagged: "4,020.00 + tax 281.40 = 4,301.40, but the invoice total says 4,310.40 (9.00 more)." Subtotal, tax and total highlighted. | ✅ |
| 02 | Summit Janitorial | One line wrong: 1,200 × 0.85 = 1,020.00, printed 1,200.00 | Needs review, only that line flagged | Flagged only the floor waxing line, and that line highlighted. Tax of 0.00 (exempt) handled correctly. | ✅ |
| 03 | Thornbury Print & Design (UK, £) | Date printed as 03/04/2026, no due date | Ambiguous date flagged, missing due date flagged | Missing due date flagged. **Ambiguous date not flagged**: the AI read it as 3 April 2026 and the check passed it. | ❌ |
| 04 | Brightline again, new invoice number | Same invoice resubmitted with a new number and a comma in the name | Needs review, possible duplicate | Flagged as same vendor, total and date as INV-2026-0417. The comma didn't stop the match. **But the highlight was on the invoice number**, which wasn't part of the match. | ⚠️ |
| 05 | Lakeside Plumbing, blurry scan | Tilted, blurry, grainy, low-contrast scan with a scanner streak, and 5.5 hours of labour | Every number read correctly | Every field read correctly, including 5.5 hours. Looks fine. | ✅ |
| 06 | Riverside Tree Care, messy layout | No "Invoice No" label, "Nov 3rd 2026", "Due on receipt", a discount row, no tax line | Needs review for due date; watch the discount | Read "RTC 2026/88" as the invoice number and 3 Nov 2026 correctly. **"Due on receipt" flagged twice** for the same problem. **The AI included the discount as a line item, against my instruction.** | ⚠️ |
| 07 | A price-change letter, not an invoice | A document with amounts and dates that isn't a bill | Nothing invented, most fields empty | Nothing invented. It didn't grab $48,200 or $50,100 as a total. All checks that couldn't run were shown as "Not checked". **But the duplicate check said "No earlier upload matches"**, which oversells what it could check with no vendor or number. | ⚠️ |
| 00 again | Exact same file | Exact duplicate | Needs review, duplicate | Flagged both matches: the same file as INV-2026-0417, and the same vendor, total and date as INV-2026-0452. | ✅ |

### What went wrong, and why

**1. The ambiguous date (test 03). The most important finding.**
I'd told the AI: "if a date is ambiguous, leave the converted date empty". The backup model guessed anyway and read 03/04/2026 as 3 April. My date check only flagged dates the AI left empty, so it effectively trusted the AI's opinion of what's ambiguous. The clerk would have seen "3 Apr 2026" with a pass. If the supplier meant 4 March, that's a wrong date and nobody would have been warned.

Interestingly, when the main model was tested on a similar date earlier, it *did* leave it empty. Same instruction, different model, different behaviour. That's the whole reason the checks exist: I can't rely on the model following instructions.

**Fix:** my own code now decides. If a printed date is all numbers and both the day and month parts are 12 or under (and different), it's flagged, whatever the AI converted it to. The reason says what it was read as and what else it could mean.

**2. The discount (test 06). My instruction was wrong.**
I'd told the AI not to include discount rows as line items. It included the −249.00 discount anyway, and that was right: 1,950 + 540 − 249 = 2,241, which matches the subtotal. If it had followed my rule, the "lines add up to the subtotal" check would have falsely flagged a correct invoice.

**Fix:** the instruction now says discounts and credits *are* line items, with negative amounts.

**3. Smaller issues**
- "Due on receipt" was flagged by two checks for the same problem. Fixed so only the date check flags it, the same rule I'd already used for the invoice date.
- For the resubmission (04), the highlight was on the invoice number, but the match was on vendor, date and total. Fixed so the highlights follow whichever rule actually matched.
- For the letter (07), the duplicate pass reason now says "Only checked for an identical file, because no vendor or invoice number was found."

### Round 2: re-test after fixes

I cleared the history and re-uploaded 00, 03, 04, 06 and 07 in order.

| # | Result after fix | Right? |
|---|---|---|
| 00 | Looks fine | ✅ |
| 03 | Flagged: "Invoice date is printed as "03/04/2026". It was read as 3 Apr 2026, but it could also mean 4 Mar 2026. Please confirm." Invoice date highlighted. Missing due date still flagged. | ✅ |
| 04 | Duplicate flagged, with vendor, invoice date and total highlighted | ✅ |
| 06 | "Due on receipt" flagged once. The discount line has no quantity or price, so the line maths skips it, and the lines add up to the subtotal. | ✅ |
| 07 | Duplicate reason: "Only checked for an identical file, because no vendor or invoice number was found." | ✅ |

---

## Other problems found while testing

| Problem | How I noticed | What I did |
|---|---|---|
| The PDF preview got smaller with every upload in the same session | Uploading several PDFs in a row | Ruled out my own code (the viewer wasn't reused, old file links were cleared, and the box size was fixed). The cause was the browser's built-in PDF viewer picking its own zoom. Fixed by telling it to fit the width, plus a fixed-height preview and an "Open in new tab" link. Re-tested with three PDFs in a row. |
| The main model `gemini-3.8-flash` failed on every call ("high demand") | The first uploads | Switched to `gemini-3.6-flash`. |
| `gemini-3.6-flash` was then overloaded too (503/504) | "AI service is busy" errors. The AI Studio dashboard showed only 19 requests and no usage-limit errors, so it was Google's capacity, not my quota. | Added a backup model (`gemini-3.5-flash-lite`), tried once when the main model is busy, slow or at its limit. The screen says which model read the invoice. |
| A real usage-limit error (429) | The error message changed to the usage-limit one | It cleared after a minute, so it was the per-minute limit. The backup model now also covers this case. |
| An upload took about 32 seconds when the main model was slow | The terminal log | Each model call now times out after 30 seconds, and the loading message says it can take up to a minute. |
| An unclear date could reject the whole invoice | Reviewing the first version | Now only that date is left empty; everything else is kept. |

---

## Live site check

After deploying to https://invoice-trust-check.vercel.app, I cleared the upload history and checked:
- The health check confirmed the server can see the API key (without showing it).
- 01 (wrong total) was flagged with the 9.00 difference.
- 05 (blurry scan) was read correctly: Looks fine.
- Uploading 01 again was flagged as a duplicate, which proves the live site reaches the database.

---

## What this testing doesn't prove

- These are 9 fictional invoices that I designed myself. Real invoices are more varied: multi-page, handwritten, photographed on phones, other languages.
- Every test invoice in this log was read by the backup model, because the main model was overloaded on the day.
- I checked each field by eye. With more time, I'd build a larger set of invoices with known answers, and measure accuracy per field and per model.
