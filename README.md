# The Invoice That Almost Got Paid: Deepan H

A small web tool for a council accounts team. A clerk uploads a supplier invoice (PDF or scan), AI reads the fields, and then my own code checks whether that data can be trusted. The clerk sees "Looks fine" or "Needs review", with a plain reason for every flag and the original invoice right next to what the AI read.

The one idea the whole project is built around: **the AI reads the invoice, but my code decides whether to trust it, and a person makes the final call.**

---

## The problem, in my words

The accounts team gets hundreds of supplier invoices a week and retypes them into the payment system. Retyping is slow and people make mistakes, and last month one invoice was paid twice. That is public money, so a mistake isn't just an inconvenience.

AI can read invoices quickly, but AI can also misread a number, swap a date, or invent something that looks believable. So "just use AI" swaps one kind of error for another, harder to spot one. What the clerk actually needs is not just extracted data, but help knowing **which invoices they can move quickly on and which ones need a careful look, and why.**

So I treated this as a trust problem, not only an extraction problem.

---

## Questions I asked (and the answers), and questions I'd still ask

I sent five questions to SmartDocs before building. I hadn't received replies by the time I submitted, so I wrote down an assumption for each one and carried on, as the brief says. Full details, including how each assumption shaped the build, are in [QUESTIONS.md](QUESTIONS.md).

| Question I asked | Answer | What I assumed instead |
|---|---|---|
| Who will use this every day, and how comfortable are they with tech? | No reply yet | Accounts clerks who know invoices well but aren't technical. One simple screen, plain language, no jargon. |
| If the tool isn't sure about something, should it flag it or block approval? | No reply yet | Flag, don't block. The tool advises; the clerk decides. |
| Should duplicate checks cover all past invoices, or only ones uploaded here? | No reply yet | Only invoices uploaded through this tool, since I have no access to the payment system. |
| Is there purchase order or payment data to compare against? | No reply yet | No. The invoice is checked against itself. |
| Can invoice data be sent to an outside AI service? | No reply yet | Not real invoice data on a free tier. Sample invoices only for this prototype. |

Questions I'd still ask (more in QUESTIONS.md):
- What date format do your suppliers mostly use? (This decides how risky dates like 03/04/2026 really are.)
- Can I check duplicates against the payment system's history of paid invoices? That's where the double payment would really be caught.
- Do you have a list of approved suppliers and their bank details? A changed bank account is a classic fraud signal.
- When a clerk overrides a flag, do you need a record of who did it and why?

---

## Assumptions I made

- **Users** are accounts clerks, not technical people. Everything on screen is plain English.
- **Flag, never block or auto-approve.** The tool never says "Approved" or "Rejected". It says "Looks fine" or "Needs review", and always shows why.
- **Duplicates** are checked only against invoices uploaded through this tool.
- **No purchase order or payment data**, so the checks are about whether the invoice is consistent with itself.
- **Privacy:** I only used made-up sample invoices. Google's free Gemini tier may use submitted data to improve its products, so real council invoices (with supplier bank details and personal data) should only go through a paid or enterprise plan with proper data-processing terms, approved by the council.
- **One invoice per upload**, up to 4 MB, as PDF, PNG, JPG or WEBP.
- **A missing tax line means zero tax**, but the tool says so in the reason instead of hiding it.
- **Dates** like 03/04/2026 are treated as ambiguous, because a UK supplier and a US supplier would mean different things.

---

## What I built and how to run it

### What it does

1. The clerk uploads an invoice.
2. **Gemini** reads it and returns structured data in a fixed shape: vendor, invoice number, invoice and due dates (both as printed and converted), currency, line items, subtotal, tax and total. It's told to leave a field empty rather than guess.
3. **Zod** checks the AI's reply has the right shape before anything uses it.
4. **My trust checks** (plain TypeScript, no AI) run on the result:
   - Required details present (vendor, invoice number, invoice date, total, at least one line)
   - Due date and currency present
   - Dates read reliably, including spotting ambiguous dates like 03/04/2026 **myself**, whatever the AI converted them to
   - Each line: quantity × unit price = amount (allowing 1 cent for rounding)
   - Line items add up to the subtotal
   - Subtotal + tax = total
   - Dates make sense (not in the future, due date not before invoice date)
   - Total is above zero
   - **Possible duplicate**: same file, same vendor + invoice number, or same vendor + total + date (a resubmission with a new number)
5. The results screen shows the invoice on the left and what the AI read on the right. Any field involved in a problem is outlined with "Check this". Every check is listed under "Needs review", "Not checked" or "Passed", each with a reason, for example: *"Subtotal 4,020.00 + tax 281.40 = 4,301.40, but the invoice total says 4,310.40 (9.00 more)."*

### Design choices worth explaining

- **AI reads, code decides.** The AI never sees the checks and never decides approval. The checks are a pure function with unit tests, so they behave the same way every time.
- **Empty is better than a guess.** A missing value is easy to flag. A believable wrong value is the dangerous one.
- **Money is compared in whole cents**, to avoid floating-point errors like 0.1 + 0.2 ≠ 0.3.
- **"Not checked" is shown, not hidden.** If a check couldn't run (for example, no subtotal on the invoice), the clerk sees that, so they know what wasn't verified.
- **Pinned AI models, with a backup.** The main model is `gemini-3.6-flash`. If it's overloaded, times out or hits its usage limit, the app tries `gemini-3.5-flash-lite` once, and the screen says which model read the invoice. I pinned exact versions instead of a "latest" alias, so results don't change without me knowing.
- **If the database is down, the clerk still gets their results.** The duplicate check shows as "Not checked" with the reason, instead of the whole upload failing.
- **Plain design on purpose.** It's a finance tool used all day by clerks, so I kept it calm and readable: light theme, status shown with text and icons as well as colour.

### Tech stack

Next.js 16 (App Router) with React and TypeScript, Tailwind CSS, Google Gemini via the `@google/genai` SDK with structured output, Zod, Neon Postgres with Drizzle ORM, Vitest, and Vercel for hosting.

### Run it locally

You'll need Node.js 22.9 or newer (the `db:clear` script uses a Node option added in 22.9), a free Gemini API key from https://aistudio.google.com, and a free Postgres database from https://neon.tech.

```bash
git clone https://github.com/deepxnn/invoice-checker.git
cd invoice-checker
npm install
```

Copy `.env.example` to `.env.local` and fill in both values:

```
GEMINI_API_KEY=your-gemini-key
DATABASE_URL=your-neon-connection-string
```

Then:

```bash
npm run db:push    # creates the invoices table
npm run dev        # starts the app at http://localhost:3000
npm test           # runs the unit tests
npm run db:clear   # empties the upload history (useful between test runs)
```

On Windows, if `npm test` fails with "Cannot read properties of undefined (reading 'config')", check that your terminal path starts with a capital drive letter (`D:\...`, not `d:\...`). It's a Vitest issue on Windows, not the app.

The API key and database URL stay on the server only. `.env.local` is ignored by Git, and on Vercel both are set as environment variables.

### Known limits

- **Duplicates are only checked against uploads in this tool**, not the council's payment history. That's the biggest gap for the real "paid twice" problem.
- **No purchase order matching.** The tool can't tell if an invoice is for something the council actually ordered.
- **The tax rate isn't checked.** The tool checks subtotal + tax = total, but not that 8% of the subtotal really equals the tax shown.
- **Vendor matching is simple.** "Brightline Office Supplies, Inc." matches "BRIGHTLINE OFFICE SUPPLIES INC", but "Brightline Office Supplies" without the "Inc" would not.
- **Only tested on single-page invoices.** Multi-page PDFs should work but I haven't tested them.
- **No logins.** Anyone with the link can upload, and everyone shares one upload history. There's also no record of what the clerk decided.
- **Free AI tier.** Google's models were overloaded several times during testing. The backup model helps, but if both are busy the clerk has to try again later.
- **One database for local testing and the live site.** Fine for a prototype, not for real use.
- **Times are shown in UTC**, since I don't know the council's timezone.

---

## How I checked it works

Full details are in [VERIFICATION.md](VERIFICATION.md).

- **60 unit tests** (Vitest) cover the trust checks, duplicate rules, name matching, the backup-model decision, the usage-limit log line and the database timeout. They test my own code with made-up data and don't call the AI. Run them with `npm test`.
- **8 test invoices, 9 uploads**, including messy ones: a clean invoice, a wrong total, a wrong line, a UK-style ambiguous date, a resubmitted invoice with a new number, a blurry tilted scan, a messy invoice with a discount and no invoice number label, and a letter that isn't an invoice. The ninth upload was the clean invoice again, as an exact duplicate. For each one I compared every field on screen against the actual invoice.
- **The tests found real problems**, which I fixed and re-tested:
  - The AI read the ambiguous date 03/04/2026 as 3 April, even though I'd told it to leave ambiguous dates empty, and my date check trusted it. I moved that decision into my own code.
  - My instruction told the AI to leave discount rows out of the line items, which would have made the totals look wrong. The AI ignored it and included the discount, which was actually right, so I fixed the instruction.
  - "Due on receipt" was flagged twice, and the duplicate highlights pointed at the wrong fields.
  - The PDF preview shrank with every upload because the browser's PDF viewer was picking its own zoom.
- **Live site tested** after deploying: health check, a flagged invoice, a clean scan, and a duplicate, to prove the live site reaches both Gemini and the database.

---

## How I used AI tools

I used two AI tools, and I was responsible for checking everything they produced.

- **Claude Code** wrote the code. I gave it one focused prompt per step, read every command before approving it, and reviewed what it changed before committing.
- **Claude (chat)** was my planning partner. I used it to break the challenge into steps, write the prompts for Claude Code, review Claude Code's output with me, and generate the fictional test invoices.
- **Gemini** is part of the product itself. It reads the invoices.

How I checked their work:
- I ran the tests myself rather than trusting "all tests pass".
- I compared every extracted field against the real invoice, for all 9 test uploads.
- When Claude Code made a claim, I asked it to verify it against the documentation.
- I kept a running log of mistakes in [DEVLOG.md](DEVLOG.md).

Where the AI got things wrong, and how I caught it:
- **Gemini guessed an ambiguous date** despite being told not to, and **ignored my discount instruction** (correctly, as it turned out). Both were caught by comparing screens with invoices. This is why I don't rely on the model following instructions: my code checks the result.
- **Claude Code assumed** Gemini's free-tier quota was shared between models, and used that to decide the backup model shouldn't be used on a usage-limit error. When I asked it to verify, the docs didn't support it, so I changed the design to one that's safe either way.
- **Claude Code's first model choice** (`gemini-3.8-flash`) failed on every call because Google said it was under high demand. We switched to `gemini-3.6-flash` and later added the backup model.
- **The Gemini SDK retries up to 5 times by default**, so an early test hung for over five minutes. Claude Code added a timeout and turned off automatic retries.
- **Its first trust-check version** hid checks it couldn't run, flagged one problem twice, and could misjudge "today" across timezones. I asked for changes on all of these.
- **It said a commit hadn't happened when it had**, and once ran a database command I hadn't asked for. Both were harmless, but they're why I check git and approve commands myself.
- **Neon offered an automatic "agent setup" prompt.** I skipped it, because it would have replaced database code I'd already reviewed.

---

## What I'd do next with more time

1. **Check duplicates against the payment system's history**, not just this tool's uploads.
2. **Match invoices to purchase orders and goods received** (three-way matching), if that data is available.
3. **A supplier list with bank details**, flagging unknown suppliers and changed bank accounts.
4. **Logins and an audit trail**, recording which clerk approved or overrode a flag and why.
5. **Check the tax rate**, not just that the tax adds up.
6. **A proper evaluation set**: a larger batch of real-looking invoices with known answers, so I can measure accuracy per field and compare models with numbers instead of a handful of examples.
7. **A council setting for date format**, so dates are read the way the council's suppliers actually write them.
8. **Separate test and live databases**, and a paid AI plan with proper data-processing terms before any real invoice is used.
9. **Multi-page and batch uploads**, since the team handles hundreds of invoices a week.

---

## Demo: https://drive.google.com/file/d/1EheGAPWSsSt9U3KBr6sfz5hvaUCjWsd4/view?usp=sharing
