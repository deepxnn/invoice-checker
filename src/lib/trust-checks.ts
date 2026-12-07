import type { Invoice, LineItem } from "./invoice-schema";

export type CheckStatus = "pass" | "review" | "not_checked";

export type Check = {
  id: string;
  label: string;
  status: CheckStatus;
  reason: string;
  // For a check with several rules (the duplicate check), which ones fired, so the screen can highlight the right fields.
  rules?: string[];
};

export type TrustResult = {
  overall: "looks_fine" | "needs_review";
  checks: Check[];
};

// Floats can't represent most decimal amounts exactly (0.1 + 0.2 !== 0.3), so every
// money comparison happens in whole cents.
export function cents(value: number): number {
  return Math.round(value * 100);
}

export function formatCents(value: number): string {
  return (value / 100).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// Formatted by hand rather than with Date so a YYYY-MM-DD string can't shift a day across time zones.
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function isBlank(value: string | null): boolean {
  return value === null || value.trim() === "";
}

function check(id: string, label: string, problems: string[], passReason: string): Check {
  return problems.length > 0
    ? { id, label, status: "review", reason: problems.join(" ") }
    : { id, label, status: "pass", reason: passReason };
}

// Shown when the values a check needs are missing, so the clerk sees what we couldn't verify.
function notChecked(id: string, label: string, why: string): Check {
  return { id, label, status: "not_checked", reason: `Not checked: ${why}` };
}

function lineName(item: LineItem, index: number): string {
  return isBlank(item.description) ? `Line ${index + 1}` : `Line ${index + 1} (${item.description!.trim()})`;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function requiredFields(invoice: Invoice): Check {
  const missing: string[] = [];
  if (isBlank(invoice.vendorName)) missing.push("vendor name");
  if (isBlank(invoice.invoiceNumber)) missing.push("invoice number");
  // A printed-but-unclear date is flagged by the date check instead, so it isn't reported twice.
  if (invoice.invoiceDate === null && isBlank(invoice.invoiceDateRaw)) missing.push("invoice date");
  if (invoice.total === null) missing.push("total");
  if (invoice.lineItems.length === 0) missing.push("line items");

  return check(
    "required-fields",
    "Required details present",
    missing.length > 0
      ? [`Missing or unreadable: ${joinList(missing)}. Please check these on the original invoice.`]
      : [],
    "Vendor name, invoice number, invoice date, total and at least one line item were all found.",
  );
}

function dueDateAndCurrency(invoice: Invoice): Check {
  const problems: string[] = [];
  // A printed-but-unclear due date (e.g. "Due on receipt") is flagged by the date check instead, so it isn't reported twice.
  if (invoice.dueDate === null && isBlank(invoice.dueDateRaw)) {
    problems.push("No due date was found, and it's needed to schedule the payment.");
  }
  if (isBlank(invoice.currency)) {
    problems.push("No currency was found, so the amount to pay isn't certain.");
  }

  return check(
    "due-date-and-currency",
    "Due date and currency",
    problems,
    invoice.dueDate !== null
      ? `Due date (${formatDate(invoice.dueDate)}) and currency (${invoice.currency}) were both found.`
      : `A due date is printed ("${invoice.dueDateRaw?.trim()}") and the currency (${invoice.currency}) was found. The date itself is checked separately below.`,
  );
}

// A purely numeric date whose first two parts are both 1–12 and different, e.g. 03/04/2026, reads
// differently day-first and month-first. Decided here, not by the AI: in testing a model converted
// "03/04/2026" to a date even though it was told to return null for ambiguous dates.
function ambiguousParts(raw: string): { first: number; second: number } | null {
  const match = raw.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}$/);
  if (!match) return null;
  const first = Number(match[1]);
  const second = Number(match[2]);
  if (first < 1 || first > 12 || second < 1 || second > 12 || first === second) return null;
  return { first, second };
}

// Exported so the results screen highlights exactly the dates this check flags.
export function isAmbiguousDate(raw: string | null): boolean {
  return raw !== null && ambiguousParts(raw) !== null;
}

function ambiguousDateProblem(name: string, raw: string, iso: string | null): string {
  const { first, second } = ambiguousParts(raw)!;
  const printed = `${capitalise(name)} is printed as "${raw}"`;
  const bothMeanings = `${first} ${MONTHS_LONG[second - 1]} or ${second} ${MONTHS_LONG[first - 1]}`;
  if (iso === null) return `${printed}, which could mean ${bothMeanings}. Please confirm.`;

  const [year, month, day] = iso.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  // The other reading keeps the year the AI read, since only day and month can be swapped.
  const other =
    day === first && month === second ? `${year}-${pad(first)}-${pad(second)}`
    : day === second && month === first ? `${year}-${pad(second)}-${pad(first)}`
    : null;
  return other
    ? `${printed}. It was read as ${formatDate(iso)}, but it could also mean ${formatDate(other)}. Please confirm.`
    : `${printed}. It was read as ${formatDate(iso)}, but it could mean ${bothMeanings}. Please confirm.`;
}

function datesReadReliably(invoice: Invoice): Check {
  const dates = [
    { name: "invoice date", raw: invoice.invoiceDateRaw, iso: invoice.invoiceDate },
    { name: "due date", raw: invoice.dueDateRaw, iso: invoice.dueDate },
  ].filter((d) => !isBlank(d.raw));
  if (dates.length === 0) return notChecked("dates-read", "Dates read reliably", "no dates are printed on the invoice.");

  const problems: string[] = [];
  const readOk: string[] = [];
  for (const { name, raw, iso } of dates) {
    if (isAmbiguousDate(raw)) {
      problems.push(ambiguousDateProblem(name, raw!, iso));
    } else if (iso === null) {
      problems.push(`${capitalise(name)} is printed as "${raw}", which couldn't be read as a clear date. Please confirm.`);
    } else {
      readOk.push(`${name} "${raw}" was read as ${formatDate(iso)}`);
    }
  }

  return check("dates-read", "Dates read reliably", problems, `${capitalise(joinList(readOk))}.`);
}

// Suppliers round each line to the penny, so a line can be 0.01 off quantity × unit price and still be right.
const LINE_TOLERANCE_CENTS = 1;

// Multiply by the unit price in cents so a fractional quantity (e.g. 1.5 hours) still rounds once.
function expectedLineCents(item: LineItem): number {
  return Math.round(item.quantity! * cents(item.unitPrice!));
}

// Exported so the results screen highlights exactly the lines this check flags.
export function lineMathsWrong(item: LineItem): boolean {
  if (item.quantity === null || item.unitPrice === null || item.amount === null) return false;
  return Math.abs(expectedLineCents(item) - cents(item.amount)) > LINE_TOLERANCE_CENTS;
}

function lineItemMaths(invoice: Invoice): Check {
  const complete = invoice.lineItems
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.quantity !== null && item.unitPrice !== null && item.amount !== null);
  if (complete.length === 0) {
    return notChecked(
      "line-item-maths",
      "Line item maths",
      invoice.lineItems.length === 0
        ? "no line items on the invoice."
        : "no line shows a quantity, unit price and amount together.",
    );
  }

  const problems: string[] = [];
  for (const { item, index } of complete) {
    const expected = expectedLineCents(item);
    const printed = cents(item.amount!);
    if (lineMathsWrong(item)) {
      problems.push(
        `${lineName(item, index)}: ${item.quantity} × ${formatCents(cents(item.unitPrice!))} = ${formatCents(expected)}, but the amount says ${formatCents(printed)}.`,
      );
    }
  }

  const skipped = invoice.lineItems.length - complete.length;
  const skippedNote = skipped > 0
    ? ` (${skipped} line${skipped === 1 ? "" : "s"} without a quantity or unit price ${skipped === 1 ? "was" : "were"} not checked.)`
    : "";

  return check(
    "line-item-maths",
    "Line item maths",
    problems,
    `For ${complete.length === 1 ? "the 1 line item" : `all ${complete.length} line items`} checked, quantity × unit price equals the amount (allowing 0.01 for rounding).${skippedNote}`,
  );
}

function lineItemsMatchSubtotal(invoice: Invoice): Check {
  const label = "Line items add up to the subtotal";
  if (invoice.subtotal === null) return notChecked("lines-match-subtotal", label, "no subtotal on the invoice.");
  if (invoice.lineItems.length === 0) return notChecked("lines-match-subtotal", label, "no line items on the invoice.");

  const noAmount = invoice.lineItems
    .map((item, index) => (item.amount === null ? lineName(item, index) : null))
    .filter((name): name is string => name !== null);
  if (noAmount.length > 0) {
    return check("lines-match-subtotal", label, [
      `${joinList(noAmount)} ${noAmount.length === 1 ? "has" : "have"} no amount, so the line items can't be added up to check the subtotal.`,
    ], "");
  }

  const sum = invoice.lineItems.reduce((acc, item) => acc + cents(item.amount!), 0);
  const subtotal = cents(invoice.subtotal);
  return check(
    "lines-match-subtotal",
    label,
    sum === subtotal
      ? []
      : [`The line items add up to ${formatCents(sum)}, but the invoice subtotal says ${formatCents(subtotal)} (${differenceText(subtotal, sum)}).`],
    `Line items add up to the subtotal (${formatCents(subtotal)}).`,
  );
}

function differenceText(printed: number, calculated: number): string {
  const diff = printed - calculated;
  return `${formatCents(Math.abs(diff))} ${diff > 0 ? "more" : "less"}`;
}

function totalAddsUp(invoice: Invoice): Check {
  const label = "Total adds up";
  if (invoice.total === null) return notChecked("total-adds-up", label, "no total on the invoice.");

  let base: number;
  let baseText: string;
  if (invoice.subtotal !== null) {
    base = cents(invoice.subtotal);
    baseText = `Subtotal ${formatCents(base)}`;
  } else {
    if (invoice.lineItems.length === 0) {
      return notChecked("total-adds-up", label, "no subtotal or line items on the invoice to compare the total with.");
    }
    if (invoice.lineItems.some((item) => item.amount === null)) {
      return notChecked("total-adds-up", label, "no subtotal on the invoice, and some line items have no amount to add up.");
    }
    base = invoice.lineItems.reduce((acc, item) => acc + cents(item.amount!), 0);
    baseText = `Line items ${formatCents(base)} (no subtotal shown)`;
  }

  const tax = invoice.tax === null ? 0 : cents(invoice.tax);
  const taxText = invoice.tax === null
    ? "tax 0.00 (no tax shown on the invoice, so treated as 0)"
    : `tax ${formatCents(tax)}`;
  const expected = base + tax;
  const total = cents(invoice.total);
  const sum = `${baseText} + ${taxText} = ${formatCents(expected)}`;

  return check(
    "total-adds-up",
    label,
    expected === total
      ? []
      : [`${sum}, but the invoice total says ${formatCents(total)} (${differenceText(total, expected)}).`],
    `${sum}, matching the invoice total.`,
  );
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function datesMakeSense(invoice: Invoice, today: string): Check {
  const label = "Dates make sense";
  const { invoiceDate, dueDate } = invoice;
  if (invoiceDate === null) return notChecked("dates-make-sense", label, "no reliable invoice date to check.");

  // "today" comes from the server, which runs in UTC, while the council and supplier may be in another
  // time zone where it's already tomorrow. One day of grace stops that from flagging genuine invoices.
  const latestAllowed = addDays(today, 1);

  // ISO YYYY-MM-DD strings sort the same way as the dates they represent.
  const problems: string[] = [];
  if (invoiceDate > latestAllowed) {
    problems.push(`The invoice date (${formatDate(invoiceDate)}) is in the future (today is ${formatDate(today)}).`);
  }
  if (dueDate !== null && dueDate < invoiceDate) {
    problems.push(`The due date (${formatDate(dueDate)}) is before the invoice date (${formatDate(invoiceDate)}).`);
  }

  const passParts = [
    invoiceDate > today
      ? `The invoice date (${formatDate(invoiceDate)}) is only one day ahead of the server's date, which time zones can explain`
      : `The invoice date (${formatDate(invoiceDate)}) is not in the future`,
  ];
  if (dueDate !== null) passParts.push(`the due date (${formatDate(dueDate)}) is not before it`);

  return check("dates-make-sense", label, problems, `${joinList(passParts)}.`);
}

function totalAboveZero(invoice: Invoice): Check {
  if (invoice.total === null) return notChecked("total-above-zero", "Total is above zero", "no total on the invoice.");
  const total = cents(invoice.total);
  return check(
    "total-above-zero",
    "Total is above zero",
    total > 0
      ? []
      : [`The total is ${formatCents(total)}. A zero or negative total could be a credit note or a misread, so please check it.`],
    `The total (${formatCents(total)}) is above zero.`,
  );
}

/**
 * Decides, without any AI, whether the extracted data can be trusted.
 * It only flags; a human always makes the final call.
 * A check whose inputs are missing is "not_checked": shown to the clerk, but it doesn't change the overall result.
 */
export function runTrustChecks(invoice: Invoice, today: string): TrustResult {
  const checks = [
    requiredFields(invoice),
    dueDateAndCurrency(invoice),
    datesReadReliably(invoice),
    lineItemMaths(invoice),
    lineItemsMatchSubtotal(invoice),
    totalAddsUp(invoice),
    datesMakeSense(invoice, today),
    totalAboveZero(invoice),
  ];

  return { overall: overallResult(checks), checks };
}

// Exported so checks run elsewhere (e.g. the duplicate check, which needs the database) use the same rule.
export function overallResult(checks: Check[]): TrustResult["overall"] {
  return checks.some((c) => c.status === "review") ? "needs_review" : "looks_fine";
}
