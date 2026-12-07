import type { Invoice } from "./invoice-schema";
import { invoiceNumberKey, vendorKey } from "./normalise";
import { cents, formatCents, formatDate, type Check } from "./trust-checks";

// The fields of an upload that duplicate detection compares.
export type DuplicateFields = {
  fileHash: string;
  vendorKey: string | null;
  invoiceNumberKey: string | null;
  invoiceDate: string | null;
  totalCents: number | null;
};

// An earlier upload, with what the clerk needs to find it again.
export type PastUpload = DuplicateFields & {
  invoiceNumber: string | null;
  uploadedAt: Date;
};

const ID = "duplicates";
const LABEL = "Possible duplicate";

export function duplicateFields(invoice: Invoice, fileHash: string): DuplicateFields {
  return {
    fileHash,
    vendorKey: vendorKey(invoice.vendorName),
    invoiceNumberKey: invoiceNumberKey(invoice.invoiceNumber),
    invoiceDate: invoice.invoiceDate,
    totalCents: invoice.total === null ? null : cents(invoice.total),
  };
}

// Strongest rule first. Each earlier upload is reported once, under the strongest rule it matches:
// an identical file also matches on vendor and number, and saying so three times adds nothing.
function matchedRule(current: DuplicateFields, past: PastUpload): string | null {
  if (current.fileHash === past.fileHash) return "Same file as";

  // Missing values never count as equal, or every invoice without a number would match every other.
  const sameVendor = current.vendorKey !== null && current.vendorKey === past.vendorKey;
  if (!sameVendor) return null;

  if (current.invoiceNumberKey !== null && current.invoiceNumberKey === past.invoiceNumberKey) {
    return "Same vendor and invoice number as";
  }
  if (
    current.totalCents !== null && current.totalCents === past.totalCents &&
    current.invoiceDate !== null && current.invoiceDate === past.invoiceDate
  ) {
    return "Same vendor, total and invoice date as";
  }
  return null;
}

// Always UTC, and labelled, so the clerk isn't misled about which clock the time is on.
function formatUploadedAt(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  // Reuses formatDate so months read the same as in the other checks (Intl's en-GB says "Sept").
  return `${formatDate(`${parts.year}-${parts.month}-${parts.day}`)} at ${parts.hour}:${parts.minute} UTC`;
}

function describe(past: PastUpload): string {
  const number = past.invoiceNumber?.trim() || "no invoice number";
  const total = past.totalCents === null ? "no total" : formatCents(past.totalCents);
  return `an invoice uploaded on ${formatUploadedAt(past.uploadedAt)} (${number}, ${total}).`;
}

/** Flags an upload that may already have been submitted. Pure: the caller loads the past uploads. */
export function checkDuplicates(current: DuplicateFields, past: PastUpload[]): Check {
  const matches = past
    .map((p) => ({ past: p, rule: matchedRule(current, p) }))
    .filter((m): m is { past: PastUpload; rule: string } => m.rule !== null)
    .sort((a, b) => a.past.uploadedAt.getTime() - b.past.uploadedAt.getTime());

  if (matches.length === 0) {
    return {
      id: ID,
      label: LABEL,
      status: "pass",
      reason: "No earlier upload matches this vendor and invoice number, amount and date, or file.",
    };
  }

  return {
    id: ID,
    label: LABEL,
    status: "review",
    reason: matches.map((m) => `${m.rule} ${describe(m.past)}`).join(" "),
  };
}

// Used when the database can't be reached: the clerk sees duplicates weren't checked, and the upload still works.
export const DUPLICATES_NOT_CHECKED: Check = {
  id: ID,
  label: LABEL,
  status: "not_checked",
  reason: "Couldn't reach the history of past uploads, so duplicates were not checked.",
};
