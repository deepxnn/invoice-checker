import { describe, expect, it } from "vitest";

import { invoiceNumberKey, vendorKey } from "./normalise";

describe("normalisation", () => {
  it("makes invoice numbers match despite case, spaces and punctuation", () => {
    expect(invoiceNumberKey("INV-0042")).toBe("inv0042");
    expect(invoiceNumberKey("inv 0042")).toBe(invoiceNumberKey("INV-0042"));
    expect(invoiceNumberKey(" Inv/0042. ")).toBe("inv0042");
  });

  it("makes vendor names match despite case, spaces and punctuation", () => {
    expect(vendorKey("Brightline Office Supplies, Inc.")).toBe("brightlineofficesuppliesinc");
    expect(vendorKey("BRIGHTLINE OFFICE SUPPLIES INC")).toBe(vendorKey("Brightline Office Supplies, Inc."));
  });

  it("does nothing cleverer than that", () => {
    expect(invoiceNumberKey("INV-42")).not.toBe(invoiceNumberKey("INV-0042"));
    expect(vendorKey("Acme Ltd")).not.toBe(vendorKey("Acme Limited"));
  });

  it("returns null for missing or punctuation-only values, so they never match each other", () => {
    expect(vendorKey(null)).toBeNull();
    expect(invoiceNumberKey("")).toBeNull();
    expect(invoiceNumberKey(" - ")).toBeNull();
  });
});
