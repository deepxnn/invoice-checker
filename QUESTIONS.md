# Questions & Assumptions

The brief says the council is a real customer with real constraints, and that I should decide what I need to know, ask, and state my assumptions where answers are missing.

I sent five questions to SmartDocs before I started building (Sunday 6 December). I hadn't received any replies by the time I submitted, so for each one I wrote down what I assumed, built it so that assumption is easy to change, and noted what I'd change if the answer turns out different.

---

## Questions I asked

### 1. Who'll actually use this every day? Are they comfortable with tech, or should I keep it really simple?

**Answer:** No reply yet.

**What I assumed:** Accounts clerks who know invoices very well but aren't technical, and who will use this many times a day.

**How it shaped the build:**
- One screen, plain English everywhere. No words like "confidence score", "JSON" or "API".
- Every flag has a full-sentence reason that says what's wrong and by how much.
- The original invoice sits next to the extracted data, so the clerk can check with their own eyes.
- Status is shown with text and icons, not just colour.

**If the answer is different:** if users are more technical, I'd add things like a raw data view or export. If they're less confident, I'd add a short guide on what each check means.

### 2. If the tool isn't sure about something it read, should it just flag it, or stop the invoice from being approved until someone checks?

**Answer:** No reply yet.

**What I assumed:** Flag it, don't block it. This tool doesn't approve or pay anything; it advises the clerk. Anything uncertain is marked "Needs review" with the reason, and only invoices that pass every check show "Looks fine". Even then, the screen says a person still makes the final decision.

**How it shaped the build:** the tool never uses the words "Approved" or "Rejected". Nothing is thrown away: a flagged invoice is still saved, so later uploads are compared against it.

**If the answer is different:** if the council wants a hard stop, the "Needs review" result could block a "Send to payment" step until a named person signs it off with a reason. That would need logins and an audit trail.

### 3. For duplicates, should I check against all past invoices, or only the ones uploaded through this tool?

**Answer:** No reply yet.

**What I assumed:** Only invoices uploaded through this tool, because I don't have access to the council's payment system.

**How it shaped the build:** every successfully read upload is saved, and each new one is compared with past uploads on three rules: the exact same file, the same supplier and invoice number, or the same supplier, total and date (to catch a resubmission with a new invoice number).

**If the answer is different:** this is the most important one. The invoice that was paid twice would only be reliably caught by checking against **paid** invoices in the payment system. The duplicate check is written as a separate function that takes a list of past records, so it could be pointed at payment system data without changing the rules.

### 4. Do you have purchase order or payment data I can compare invoices against, or is it just the invoice itself?

**Answer:** No reply yet.

**What I assumed:** Just the invoice itself.

**How it shaped the build:** the checks are about whether the invoice is consistent with itself: required details are there, the lines add up, subtotal plus tax equals the total, and the dates make sense.

**If the answer is different:** with purchase order data, I'd add matching: is this supplier on an open order, does the amount fit, were the goods received?

### 5. Is it okay to send invoice data to an outside AI service, or are there privacy rules I should keep in mind?

**Answer:** No reply yet.

**What I assumed:** Not real invoice data, and not on a free tier. Real invoices contain supplier bank details and sometimes personal data. Google's free Gemini tier may use submitted content to improve its products.

**How it shaped the build:** I only used made-up sample invoices, clearly marked as fictional. The API key is kept on the server and never sent to the browser.

**If the answer is different:** for real use, the council would need a paid or enterprise AI plan with proper data-processing terms, clear rules on how long data is kept, and probably a choice of where it's processed. If outside AI isn't allowed at all, the extraction step would need a model the council hosts itself. The trust checks would stay exactly the same either way.

---

## Other assumptions I made

- **One invoice per upload**, up to 4 MB, in PDF, PNG, JPG or WEBP. The 4 MB limit comes from the free hosting, which rejects uploads over about 4.5 MB.
- **A missing tax line means zero tax**, but the reason says so openly ("no tax shown on the invoice, so treated as 0") instead of hiding it.
- **Discounts and credits count as line items** with negative amounts, so the lines still add up to the subtotal.
- **Dates written all in numbers, where both parts are 12 or under** (like 03/04/2026), are treated as ambiguous and flagged, because a UK supplier and a US supplier would mean different dates. My own code decides this, not the AI.
- **An invoice dated up to one day ahead isn't flagged as "in the future"**, because the server runs on UTC and the council may be in a different timezone.
- **Rounding:** each line is allowed a 1 cent difference between quantity × price and the amount, because suppliers round each line. Subtotals and totals must match exactly.
- **Times are shown in UTC**, since I don't know where the council is.

---

## Questions I'd still ask

1. **What date format do your suppliers mostly use?** If most suppliers are American, 03/04/2026 almost always means 4 March, and the tool could say so instead of flagging it every time.
2. **Can the tool read the payment system's history of paid invoices?** That's where a double payment would really be caught.
3. **Do you keep a list of approved suppliers and their bank details?** A new supplier, or a known supplier with a changed bank account, is a common fraud pattern and worth flagging.
4. **What does "safe to approve" mean to your team today?** Are there amount limits where a second person must sign off?
5. **When a clerk overrides a flag, do you need a record** of who did it, when, and why, for audit?
6. **What do invoices really look like?** Multi-page PDFs, email attachments, photos taken on a phone, handwritten ones? I've only tested single-page invoices.
7. **Are there tax rules I should check?** For example, suppliers who shouldn't charge the council sales tax.
8. **How many invoices come in at your busiest time?** That decides whether a free AI tier is realistic or whether batch uploads are needed.
9. **How long should invoice data be kept, and who's allowed to see it?**
