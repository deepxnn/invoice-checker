// Deliberately simple: lowercase and keep only letters and digits, so "INV-0042" matches "inv 0042"
// and "Brightline Office Supplies, Inc." matches "BRIGHTLINE OFFICE SUPPLIES INC".
// It does not try to equate "Ltd" with "Limited" or "INV-42" with "INV-0042".
function toKey(value: string | null): string | null {
  if (value === null) return null;
  const key = value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  // An empty key would make every blank vendor or number "match" every other one.
  return key === "" ? null : key;
}

export function vendorKey(vendorName: string | null): string | null {
  return toKey(vendorName);
}

export function invoiceNumberKey(invoiceNumber: string | null): string | null {
  return toKey(invoiceNumber);
}
