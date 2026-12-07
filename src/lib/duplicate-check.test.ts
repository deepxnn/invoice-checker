import { describe, expect, it } from "vitest";

import { checkDuplicates, duplicateFields, type DuplicateFields, type PastUpload } from "./duplicate-check";
import type { Invoice } from "./invoice-schema";

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    vendorName: "Brightline Office Supplies, Inc.",
    invoiceNumber: "INV-0042",
    invoiceDateRaw: "20/11/2026",
    invoiceDate: "2026-11-20",
    dueDateRaw: null,
    dueDate: null,
    currency: "USD",
    lineItems: [],
    subtotal: null,
    tax: null,
    total: 4900,
    ...overrides,
  };
}

function current(overrides: Partial<Invoice> = {}, fileHash = "hash-new"): DuplicateFields {
  return duplicateFields(invoice(overrides), fileHash);
}

function past(
  overrides: Partial<Invoice> = {},
  { fileHash = "hash-old", uploadedAt = "2026-12-07T15:40:00Z" } = {},
): PastUpload {
  const inv = invoice(overrides);
  return { ...duplicateFields(inv, fileHash), invoiceNumber: inv.invoiceNumber, uploadedAt: new Date(uploadedAt) };
}

describe("checkDuplicates", () => {
  it("passes when there is no history", () => {
    const check = checkDuplicates(current(), []);
    expect(check).toEqual({
      id: "duplicates",
      label: "Possible duplicate",
      status: "pass",
      reason: "No earlier upload matches this vendor and invoice number, amount and date, or file.",
    });
  });

  it("(a) flags the same file uploaded before", () => {
    const earlier = past({ vendorName: "Someone Else", invoiceNumber: "X-1" }, { fileHash: "same" });
    const check = checkDuplicates(current({}, "same"), [earlier]);
    expect(check.status).toBe("review");
    expect(check.reason).toBe("Same file as an invoice uploaded on 7 Dec 2026 at 15:40 UTC (X-1, 4,900.00).");
  });

  it("(b) flags the same vendor and invoice number", () => {
    const check = checkDuplicates(current(), [past({ total: 100, invoiceDate: "2026-01-01" })]);
    expect(check.status).toBe("review");
    expect(check.reason).toBe(
      "Same vendor and invoice number as an invoice uploaded on 7 Dec 2026 at 15:40 UTC (INV-0042, 100.00).",
    );
  });

  it("(c) flags the same vendor, total and date with a different invoice number", () => {
    const check = checkDuplicates(current(), [past({ invoiceNumber: "INV-0041" })]);
    expect(check.status).toBe("review");
    expect(check.reason).toBe(
      "Same vendor, total and invoice date as an invoice uploaded on 7 Dec 2026 at 15:40 UTC (INV-0041, 4,900.00).",
    );
  });

  it("records which rule fired, so the screen can highlight the matching fields", () => {
    expect(checkDuplicates(current({}, "same"), [past({}, { fileHash: "same" })]).rules).toEqual(["same-file"]);
    expect(checkDuplicates(current(), [past({ total: 100 })]).rules).toEqual(["vendor-and-number"]);
    expect(checkDuplicates(current(), [past({ invoiceNumber: "INV-0041" })]).rules).toEqual(["vendor-total-and-date"]);
  });

  it("says only the file was compared when no vendor was found", () => {
    const check = checkDuplicates(current({ vendorName: null }), [past()]);
    expect(check.status).toBe("pass");
    expect(check.reason).toBe("Only checked for an identical file, because no vendor or invoice number was found.");
  });

  it("says only the file was compared when there is no invoice number and no total or date to match on", () => {
    const check = checkDuplicates(current({ invoiceNumber: null, total: null }), []);
    expect(check.reason).toBe("Only checked for an identical file, because no vendor or invoice number was found.");
  });

  it("keeps the normal pass reason when vendor, total and date can still be matched without a number", () => {
    const check = checkDuplicates(current({ invoiceNumber: null }), []);
    expect(check.reason).toBe("No earlier upload matches this vendor and invoice number, amount and date, or file.");
  });

  it("does not flag (c) when only two of vendor, total and date match", () => {
    const history = [
      past({ invoiceNumber: "INV-0041", total: 4901 }),
      past({ invoiceNumber: "INV-0041", invoiceDate: "2026-11-21" }),
    ];
    expect(checkDuplicates(current(), history).status).toBe("pass");
  });

  it("matches despite different case and punctuation", () => {
    const earlier = past({ vendorName: "BRIGHTLINE OFFICE SUPPLIES INC", invoiceNumber: "inv 0042", total: 1 });
    const check = checkDuplicates(current(), [earlier]);
    expect(check.status).toBe("review");
    expect(check.reason).toMatch(/^Same vendor and invoice number as .*\(inv 0042, 1\.00\)\.$/);
  });

  it("does not match a different vendor with the same invoice number", () => {
    const earlier = past({ vendorName: "Northwind Traders", total: 4900 });
    expect(checkDuplicates(current(), [earlier]).status).toBe("pass");
  });

  it("does not treat two missing invoice numbers as the same number", () => {
    const earlier = past({ invoiceNumber: null, total: 1 });
    expect(checkDuplicates(current({ invoiceNumber: null }), [earlier]).status).toBe("pass");
  });

  it("lists every match, oldest first, each under its strongest rule", () => {
    const history = [
      past({ invoiceNumber: "INV-0041" }, { uploadedAt: "2026-12-07T15:40:00Z" }),
      past({}, { fileHash: "same", uploadedAt: "2026-12-01T09:05:00Z" }),
      past({ total: 4800 }, { uploadedAt: "2026-12-03T11:00:00Z" }),
      past({ vendorName: "Northwind Traders" }, { uploadedAt: "2026-12-02T10:00:00Z" }),
    ];
    const check = checkDuplicates(current({}, "same"), history);
    expect(check.status).toBe("review");
    expect(check.reason).toBe(
      "Same file as an invoice uploaded on 1 Dec 2026 at 09:05 UTC (INV-0042, 4,900.00). " +
        "Same vendor and invoice number as an invoice uploaded on 3 Dec 2026 at 11:00 UTC (INV-0042, 4,800.00). " +
        "Same vendor, total and invoice date as an invoice uploaded on 7 Dec 2026 at 15:40 UTC (INV-0041, 4,900.00).",
    );
  });

  it("writes upload times in UTC, labelled as such", () => {
    const check = checkDuplicates(current(), [past({}, { uploadedAt: "2026-12-07T23:30:00+05:30" })]);
    expect(check.reason).toContain("uploaded on 7 Dec 2026 at 18:00 UTC (");
  });
});
