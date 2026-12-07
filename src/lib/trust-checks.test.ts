import { describe, expect, it } from "vitest";

import type { Invoice } from "./invoice-schema";
import { runTrustChecks } from "./trust-checks";

const TODAY = "2026-12-07";

function cleanInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    vendorName: "Acme Supplies Ltd",
    invoiceNumber: "INV-1001",
    invoiceDateRaw: "20/11/2026",
    invoiceDate: "2026-11-20",
    dueDateRaw: "20/12/2026",
    dueDate: "2026-12-20",
    currency: "GBP",
    lineItems: [
      { description: "Office chairs", quantity: 4, unitPrice: 250, amount: 1000 },
      { description: "Desks", quantity: 2, unitPrice: 1440, amount: 2880 },
    ],
    subtotal: 3880,
    tax: 776,
    total: 4656,
    ...overrides,
  };
}

function find(invoice: Invoice, id: string) {
  const check = runTrustChecks(invoice, TODAY).checks.find((c) => c.id === id);
  if (!check) throw new Error(`Check ${id} was not run`);
  return check;
}

describe("runTrustChecks", () => {
  it("passes every check on a clean invoice, each with a reason", () => {
    const result = runTrustChecks(cleanInvoice(), TODAY);
    expect(result.overall).toBe("looks_fine");
    expect(result.checks).toHaveLength(8);
    for (const check of result.checks) {
      expect(check.status).toBe("pass");
      expect(check.reason.length).toBeGreaterThan(0);
    }
    expect(find(cleanInvoice(), "lines-match-subtotal").reason).toBe(
      "Line items add up to the subtotal (3,880.00).",
    );
  });

  it("flags a total that doesn't equal subtotal + tax, showing the difference", () => {
    const invoice = cleanInvoice({
      lineItems: [{ description: "Services", quantity: 1, unitPrice: 4050, amount: 4050 }],
      subtotal: 4050,
      tax: 810,
      total: 4900,
    });
    const result = runTrustChecks(invoice, TODAY);
    expect(result.overall).toBe("needs_review");
    const check = find(invoice, "total-adds-up");
    expect(check.status).toBe("review");
    expect(check.reason).toBe(
      "Subtotal 4,050.00 + tax 810.00 = 4,860.00, but the invoice total says 4,900.00 (40.00 more).",
    );
  });

  it("flags line items that don't add up to the subtotal", () => {
    const invoice = cleanInvoice({ subtotal: 3900, total: 4676 });
    const check = find(invoice, "lines-match-subtotal");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("3,880.00");
    expect(check.reason).toContain("3,900.00");
    expect(runTrustChecks(invoice, TODAY).overall).toBe("needs_review");
  });

  it("flags a line where quantity × unit price ≠ amount, naming the line and both numbers", () => {
    const invoice = cleanInvoice({
      lineItems: [
        { description: "Office chairs", quantity: 4, unitPrice: 250, amount: 1100 },
        { description: "Desks", quantity: 2, unitPrice: 1440, amount: 2880 },
      ],
      subtotal: 3980,
      tax: 796,
      total: 4776,
    });
    const check = find(invoice, "line-item-maths");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("Line 1 (Office chairs)");
    expect(check.reason).toContain("1,000.00");
    expect(check.reason).toContain("1,100.00");
    expect(check.reason).not.toContain("Desks");
  });

  it("names exactly which required fields are missing", () => {
    const invoice = cleanInvoice({ vendorName: "  ", invoiceNumber: null, lineItems: [] });
    const check = find(invoice, "required-fields");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("vendor name, invoice number and line items");
    expect(check.reason).not.toContain("total");
    expect(check.reason).not.toContain("invoice date");
  });

  it("flags missing due date and currency", () => {
    const check = find(cleanInvoice({ dueDateRaw: null, dueDate: null, currency: null }), "due-date-and-currency");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("due date");
    expect(check.reason).toContain("currency");
  });

  it("flags an ambiguous date and quotes the printed text", () => {
    const invoice = cleanInvoice({ invoiceDateRaw: "03/04/2026", invoiceDate: null });
    const check = find(invoice, "dates-read");
    expect(check.status).toBe("review");
    expect(check.reason).toBe(
      'Invoice date is printed as "03/04/2026", which could mean 3 April or 4 March. Please confirm.',
    );
    expect(runTrustChecks(invoice, TODAY).overall).toBe("needs_review");
    // Only the date check flags it; the date was printed, so it isn't "missing".
    expect(find(invoice, "required-fields").status).toBe("pass");
    expect(find(invoice, "dates-make-sense").status).toBe("not_checked");
  });

  it("flags an ambiguous date even when the AI converted it, naming both meanings", () => {
    const invoice = cleanInvoice({ invoiceDateRaw: "03/04/2026", invoiceDate: "2026-04-03" });
    const check = find(invoice, "dates-read");
    expect(check.status).toBe("review");
    expect(check.reason).toBe(
      'Invoice date is printed as "03/04/2026". It was read as 3 Apr 2026, but it could also mean 4 Mar 2026. Please confirm.',
    );
    expect(runTrustChecks(invoice, TODAY).overall).toBe("needs_review");
  });

  it("flags an ambiguous due date the AI converted month-first", () => {
    const invoice = cleanInvoice({ dueDateRaw: "12/11/2026", dueDate: "2026-12-11" });
    expect(find(invoice, "dates-read").reason).toBe(
      'Due date is printed as "12/11/2026". It was read as 11 Dec 2026, but it could also mean 12 Nov 2026. Please confirm.',
    );
  });

  it("flags an ambiguous date the AI left as null exactly once", () => {
    const invoice = cleanInvoice({ invoiceDateRaw: "03/04/2026", invoiceDate: null });
    const flagged = runTrustChecks(invoice, TODAY).checks.filter((c) => c.status === "review");
    expect(flagged.map((c) => c.id)).toEqual(["dates-read"]);
  });

  it("does not flag a date that can only be read one way (25/04/2026)", () => {
    const invoice = cleanInvoice({ invoiceDateRaw: "25/04/2026", invoiceDate: "2026-04-25" });
    expect(find(invoice, "dates-read").status).toBe("pass");
  });

  it("does not flag a date that is the same either way (04/04/2026)", () => {
    const invoice = cleanInvoice({ invoiceDateRaw: "04/04/2026", invoiceDate: "2026-04-04" });
    expect(find(invoice, "dates-read").status).toBe("pass");
  });

  it("flags a printed but unreadable due date only in the date check", () => {
    const invoice = cleanInvoice({ dueDateRaw: "Due on receipt", dueDate: null });
    const flagged = runTrustChecks(invoice, TODAY).checks.filter((c) => c.status === "review");
    expect(flagged.map((c) => c.id)).toEqual(["dates-read"]);
    expect(find(invoice, "dates-read").reason).toBe(
      "Due date is printed as \"Due on receipt\", which couldn't be read as a clear date. Please confirm.",
    );
    expect(find(invoice, "due-date-and-currency").reason).toBe(
      'A due date is printed ("Due on receipt") and the currency (GBP) was found. The date itself is checked separately below.',
    );
  });

  it("lists the invoice date as missing only when nothing was printed", () => {
    const invoice = cleanInvoice({ invoiceDateRaw: null, invoiceDate: null });
    const check = find(invoice, "required-fields");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("invoice date");
  });

  it("flags an invoice date more than one day in the future", () => {
    const check = find(cleanInvoice({ invoiceDate: "2026-12-09", dueDate: "2027-01-09" }), "dates-make-sense");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("in the future");
  });

  it("allows one day of grace for time zones", () => {
    const check = find(cleanInvoice({ invoiceDate: "2026-12-08", dueDate: "2027-01-08" }), "dates-make-sense");
    expect(check.status).toBe("pass");
    expect(check.reason).toContain("time zones");
  });

  it("applies the grace day across a month end", () => {
    const invoice = cleanInvoice({ invoiceDate: "2027-01-01", dueDate: "2027-01-31" });
    expect(runTrustChecks(invoice, "2026-12-31").checks.find((c) => c.id === "dates-make-sense")?.status).toBe("pass");
    expect(runTrustChecks(invoice, "2026-12-30").checks.find((c) => c.id === "dates-make-sense")?.status).toBe("review");
  });

  it("accepts an invoice dated today", () => {
    expect(find(cleanInvoice({ invoiceDate: TODAY }), "dates-make-sense").status).toBe("pass");
  });

  it("flags a due date before the invoice date", () => {
    const check = find(cleanInvoice({ dueDate: "2026-11-10" }), "dates-make-sense");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("before the invoice date");
  });

  it("treats missing tax as 0 and says so", () => {
    const check = find(cleanInvoice({ tax: null, total: 3880 }), "total-adds-up");
    expect(check.status).toBe("pass");
    expect(check.reason).toContain("no tax shown on the invoice, so treated as 0");
  });

  it("uses the line items when there is no subtotal, and shows the subtotal check as not checked", () => {
    const invoice = cleanInvoice({ subtotal: null });
    expect(find(invoice, "total-adds-up").reason).toContain("Line items 3,880.00 (no subtotal shown)");
    const check = find(invoice, "lines-match-subtotal");
    expect(check.status).toBe("not_checked");
    expect(check.reason).toBe("Not checked: no subtotal on the invoice.");
  });

  it("doesn't let not-checked items change the overall result", () => {
    const invoice = cleanInvoice({
      lineItems: [{ description: "Annual licence", quantity: null, unitPrice: null, amount: 3880 }],
      subtotal: null,
    });
    const result = runTrustChecks(invoice, TODAY);
    const statuses = result.checks.map((c) => c.status);
    expect(statuses).toContain("not_checked");
    expect(statuses).not.toContain("review");
    expect(result.overall).toBe("looks_fine");
  });

  it("reports every check, even when nothing could be read", () => {
    const empty: Invoice = {
      vendorName: null, invoiceNumber: null, invoiceDateRaw: null, invoiceDate: null,
      dueDateRaw: null, dueDate: null, currency: null, lineItems: [],
      subtotal: null, tax: null, total: null,
    };
    const result = runTrustChecks(empty, TODAY);
    expect(result.checks).toHaveLength(8);
    for (const check of result.checks.filter((c) => c.status === "not_checked")) {
      expect(check.reason).toMatch(/^Not checked: /);
    }
    expect(result.overall).toBe("needs_review");
  });

  it("allows a line to be 0.01 off for rounding, but not more", () => {
    const roundedDown = cleanInvoice({
      lineItems: [{ description: "Consulting", quantity: 3, unitPrice: 33.33, amount: 100 }],
      subtotal: 100, tax: 0, total: 100,
    });
    expect(find(roundedDown, "line-item-maths").status).toBe("pass");

    const offByTwo = cleanInvoice({
      lineItems: [{ description: "Consulting", quantity: 3, unitPrice: 10, amount: 30.02 }],
      subtotal: 30.02, tax: 0, total: 30.02,
    });
    const check = find(offByTwo, "line-item-maths");
    expect(check.status).toBe("review");
    expect(check.reason).toContain("30.00");
    expect(check.reason).toContain("30.02");
  });

  it("keeps subtotal and total checks exact to the cent", () => {
    const subtotalOff = find(cleanInvoice({ subtotal: 3880.01, total: 4656.01 }), "lines-match-subtotal");
    expect(subtotalOff.status).toBe("review");
    expect(subtotalOff.reason).toContain("0.01 more");

    const totalOff = find(cleanInvoice({ total: 4656.01 }), "total-adds-up");
    expect(totalOff.status).toBe("review");
    expect(totalOff.reason).toContain("0.01 more");
  });

  it("matches amounts that floating-point arithmetic would get wrong", () => {
    // In plain JS, 0.1 + 0.2 === 0.30000000000000004 and 3 * 0.1 === 0.30000000000000004.
    const invoice = cleanInvoice({
      lineItems: [
        { description: "Widget A", quantity: 1, unitPrice: 0.1, amount: 0.1 },
        { description: "Widget B", quantity: 1, unitPrice: 0.2, amount: 0.2 },
        { description: "Widget C", quantity: 3, unitPrice: 0.1, amount: 0.3 },
      ],
      subtotal: 0.6,
      tax: 0.12,
      total: 0.72,
    });
    const result = runTrustChecks(invoice, TODAY);
    expect(result.checks.filter((c) => c.status === "review")).toEqual([]);
    expect(result.overall).toBe("looks_fine");
  });

  it("flags a zero or negative total", () => {
    const check = find(cleanInvoice({ lineItems: [], subtotal: 0, tax: 0, total: 0 }), "total-above-zero");
    expect(check.status).toBe("review");
    expect(find(cleanInvoice({ total: -50 }), "total-above-zero").status).toBe("review");
  });
});
