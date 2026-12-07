"use client";

import type { ReactNode } from "react";

import type { Invoice, LineItem } from "@/lib/invoice-schema";
import { DUPLICATE_RULES } from "@/lib/duplicate-check";
import {
  cents,
  formatCents,
  formatDate,
  isAmbiguousDate,
  lineMathsWrong,
  type Check,
  type CheckStatus,
  type TrustResult,
} from "@/lib/trust-checks";

export type ModelUsed = { name: string; usedFallback: boolean };

type FieldKey =
  | "vendorName"
  | "invoiceNumber"
  | "invoiceDate"
  | "dueDate"
  | "currency"
  | "lineItems"
  | "subtotal"
  | "tax"
  | "total"
  | `line-${number}`;

function blank(value: string | null): boolean {
  return value === null || value.trim() === "";
}

function when(...pairs: [boolean, FieldKey][]): FieldKey[] {
  return pairs.filter(([condition]) => condition).map(([, key]) => key);
}

function linesWhere(invoice: Invoice, test: (item: LineItem) => boolean): FieldKey[] {
  return invoice.lineItems.flatMap((item, i) => (test(item) ? [`line-${i}` as const] : []));
}

// Which fields to mark "Check this" when a check needs review. Each entry mirrors the conditions
// of the check with the same id in src/lib/trust-checks.ts or src/lib/duplicate-check.ts.
const FIELDS_FLAGGED_BY_CHECK: Record<string, (invoice: Invoice, check: Check) => FieldKey[]> = {
  "required-fields": (inv) =>
    when(
      [blank(inv.vendorName), "vendorName"],
      [blank(inv.invoiceNumber), "invoiceNumber"],
      [inv.invoiceDate === null && blank(inv.invoiceDateRaw), "invoiceDate"],
      [inv.total === null, "total"],
      [inv.lineItems.length === 0, "lineItems"],
    ),
  "due-date-and-currency": (inv) =>
    when([inv.dueDate === null && blank(inv.dueDateRaw), "dueDate"], [blank(inv.currency), "currency"]),
  "dates-read": (inv) =>
    when(
      [!blank(inv.invoiceDateRaw) && (inv.invoiceDate === null || isAmbiguousDate(inv.invoiceDateRaw)), "invoiceDate"],
      [!blank(inv.dueDateRaw) && (inv.dueDate === null || isAmbiguousDate(inv.dueDateRaw)), "dueDate"],
    ),
  "line-item-maths": (inv) => linesWhere(inv, lineMathsWrong),
  "lines-match-subtotal": (inv) => {
    const noAmount = linesWhere(inv, (item) => item.amount === null);
    return noAmount.length > 0 ? ["subtotal", ...noAmount] : ["subtotal", "lineItems"];
  },
  "total-adds-up": (inv) => [inv.subtotal !== null ? "subtotal" : "lineItems", "tax", "total"],
  "dates-make-sense": (inv) =>
    when(
      [true, "invoiceDate"],
      [inv.dueDate !== null && inv.invoiceDate !== null && inv.dueDate < inv.invoiceDate, "dueDate"],
    ),
  "total-above-zero": () => ["total"],
  duplicates: (_inv, check) => {
    const fired = new Set(check.rules ?? []);
    return when(
      [true, "vendorName"],
      [fired.has(DUPLICATE_RULES.sameFile.id) || fired.has(DUPLICATE_RULES.vendorAndNumber.id), "invoiceNumber"],
      [fired.has(DUPLICATE_RULES.vendorTotalAndDate.id), "invoiceDate"],
      [fired.has(DUPLICATE_RULES.vendorTotalAndDate.id), "total"],
    );
  },
};

function flaggedFields(invoice: Invoice, checks: Check[]): Set<FieldKey> {
  return new Set(
    checks
      .filter((c) => c.status === "review")
      .flatMap((c) => FIELDS_FLAGGED_BY_CHECK[c.id]?.(invoice, c) ?? []),
  );
}

type ResultsProps = {
  invoice: Invoice;
  result: TrustResult;
  model: ModelUsed;
  file: File;
  fileUrl: string;
  onReset: () => void;
};

export function Results({ invoice, result, model, file, fileUrl, onReset }: ResultsProps) {
  const flagged = flaggedFields(invoice, result.checks);

  return (
    <div className="mt-8">
      <Banner result={result} />
      <ReadBy model={model} />

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <InvoicePreview file={file} url={fileUrl} />
        <div className="space-y-6">
          <ExtractedData invoice={invoice} flagged={flagged} />
          <ChecksList checks={result.checks} />
        </div>
      </div>

      <div className="mt-10 border-t border-gray-200 pt-6">
        <button
          type="button"
          onClick={onReset}
          className="rounded-md bg-gray-900 px-5 py-2.5 font-medium text-white hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          Check another invoice
        </button>
      </div>
    </div>
  );
}

// Deliberately "Looks fine" / "Needs review", never "Approved" / "Rejected": the tool advises, the clerk decides.
function Banner({ result }: { result: TrustResult }) {
  const review = result.checks.filter((c) => c.status === "review");
  const notChecked = result.checks.filter((c) => c.status === "not_checked").length;

  if (result.overall === "looks_fine") {
    return (
      <section className="rounded-xl border-2 border-green-600 bg-green-50 px-6 py-5 text-green-950">
        <h2 className="text-2xl font-bold tracking-tight">
          <span aria-hidden="true">✓ </span>Looks fine
        </h2>
        <p className="mt-2">All checks passed. A person still makes the final approval decision.</p>
        {/* "All checks passed" alone would hide that some checks couldn't run at all. */}
        {notChecked > 0 && (
          <p className="mt-1 text-sm">
            {notChecked} {notChecked === 1 ? "check" : "checks"} couldn&apos;t be run; see &ldquo;Not checked&rdquo; below.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="rounded-xl border-2 border-amber-500 bg-amber-50 px-6 py-5 text-amber-950">
      <h2 className="text-2xl font-bold tracking-tight">
        <span aria-hidden="true">⚠ </span>Needs review
      </h2>
      <p className="mt-2">
        {review.length} {review.length === 1 ? "thing needs" : "things need"} a human look before approval:
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        {review.map((check) => (
          <li key={check.id}>
            <span className="font-semibold">{check.label}:</span> {check.reason}
          </li>
        ))}
      </ul>
    </section>
  );
}

// The backup model is less capable, so the clerk should know when it read the invoice.
function ReadBy({ model }: { model: ModelUsed }) {
  return (
    <p className="mt-2 text-sm text-gray-500">
      Read by: {model.name}
      {model.usedFallback && " (backup — main model was busy or at its usage limit)"}
    </p>
  );
}

// Shown from a local object URL: the file stays in the browser and isn't sent again.
// Fixed height and sticky, so the invoice stays in view beside the checks instead of stretching with them.
function InvoicePreview({ file, url }: { file: File; url: string }) {
  const isPdf = file.type === "application/pdf";
  // Asks the browser's PDF viewer to fit the page width, rather than pick (or remember) a zoom of its own.
  // Viewers that don't understand these hints ignore them.
  const pdfUrl = `${url}#view=FitH&toolbar=0&navpanes=0`;

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm lg:sticky lg:top-4 lg:self-start">
      <h2 className="text-lg font-semibold">Your invoice</h2>
      <p className="mt-1 truncate text-sm text-gray-500">{file.name}</p>
      <div className="mt-3 h-[75vh] overflow-hidden rounded-lg border border-gray-200 bg-gray-100">
        {/* key={url}: every new file gets a brand-new viewer, so nothing carries over from the last one. */}
        {isPdf ? (
          <object key={url} data={pdfUrl} type="application/pdf" className="h-full w-full">
            <p className="p-4">
              This browser can&apos;t show the PDF here. Use &ldquo;Open in new tab&rdquo; below.
            </p>
          </object>
        ) : (
          // next/image can't optimise a local blob: URL, so a plain img is the right tool here.
          // eslint-disable-next-line @next/next/no-img-element
          <img key={url} src={url} alt={`The uploaded invoice, ${file.name}`} className="h-full w-full object-contain" />
        )}
      </div>
      <a href={url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-blue-700 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
        Open in new tab
      </a>
    </section>
  );
}

function CheckThis() {
  return (
    <span className="ml-2 inline-block rounded bg-amber-200 px-1.5 py-0.5 text-xs font-semibold text-amber-950">
      Check this
    </span>
  );
}

function NotFound({ flagged }: { flagged: boolean }) {
  return flagged
    ? <span className="font-medium text-amber-800">Not found</span>
    : <span className="italic text-gray-500">Not found</span>;
}

function money(value: number | null): string | null {
  return value === null ? null : formatCents(cents(value));
}

function text(value: string | number | null): string | number | null {
  return value === null || (typeof value === "string" && value.trim() === "") ? null : value;
}

// Shows the date as we read it next to what was printed, so the clerk can spot a day/month swap.
function dateValue(iso: string | null, raw: string | null): ReactNode | null {
  if (iso !== null) {
    return (
      <>
        {formatDate(iso)}
        {!blank(raw) && <span className="block text-sm text-gray-500">printed as &ldquo;{raw}&rdquo;</span>}
      </>
    );
  }
  if (!blank(raw)) {
    return (
      <>
        &ldquo;{raw}&rdquo;
        <span className="block text-sm text-gray-600">couldn&apos;t be read as a clear date</span>
      </>
    );
  }
  return null;
}

type FieldProps = {
  label: string;
  value: ReactNode | null;
  flagged: boolean;
  numeric?: boolean;
  emphasis?: boolean;
};

function Field({ label, value, flagged, numeric = false, emphasis = false }: FieldProps) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 px-3 py-2 ${
        flagged ? "my-1 rounded-md border-2 border-amber-500 bg-amber-50" : "border-b border-gray-200"
      }`}
    >
      <dt className={emphasis ? "font-semibold text-gray-900" : "font-medium text-gray-700"}>
        {label}
        {flagged && <CheckThis />}
      </dt>
      <dd className={`text-right ${numeric ? "tabular-nums" : ""} ${emphasis ? "text-xl font-semibold text-gray-900" : ""}`}>
        {value ?? <NotFound flagged={flagged} />}
      </dd>
    </div>
  );
}

function ExtractedData({ invoice, flagged }: { invoice: Invoice; flagged: Set<FieldKey> }) {
  const details: [string, FieldKey, ReactNode | null][] = [
    ["Vendor", "vendorName", text(invoice.vendorName)],
    ["Invoice number", "invoiceNumber", text(invoice.invoiceNumber)],
    ["Invoice date", "invoiceDate", dateValue(invoice.invoiceDate, invoice.invoiceDateRaw)],
    ["Due date", "dueDate", dateValue(invoice.dueDate, invoice.dueDateRaw)],
    ["Currency", "currency", text(invoice.currency)],
  ];
  const totals: [string, FieldKey, ReactNode | null][] = [
    ["Subtotal", "subtotal", money(invoice.subtotal)],
    ["Tax", "tax", money(invoice.tax)],
    ["Total", "total", money(invoice.total)],
  ];

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-8">
      <div>
        <h2 className="text-lg font-semibold">What the AI read</h2>
        <dl className="mt-3">
          {details.map(([label, key, value]) => (
            <Field key={key} label={label} value={value} flagged={flagged.has(key)} />
          ))}
        </dl>
      </div>

      <LineItems invoice={invoice} flagged={flagged} />

      <div>
        <h2 className="text-lg font-semibold">Totals</h2>
        <dl className="mt-3">
          {totals.map(([label, key, value]) => (
            <Field
              key={key}
              label={label}
              value={value}
              flagged={flagged.has(key)}
              numeric
              emphasis={key === "total"}
            />
          ))}
        </dl>
      </div>
    </section>
  );
}

// Borders go on the cells rather than the row, because table rows don't reliably draw outlines.
function cellClass(flagged: boolean, position: "first" | "middle" | "last", align: "left" | "right"): string {
  const base = `py-2 px-2 align-top ${align === "right" ? "text-right tabular-nums" : "text-left"}`;
  if (!flagged) return `${base} border-b border-gray-200`;
  const sides = position === "first" ? "border-l-2" : position === "last" ? "border-r-2" : "";
  return `${base} border-y-2 ${sides} border-amber-500 bg-amber-50`;
}

function LineItems({ invoice, flagged }: { invoice: Invoice; flagged: Set<FieldKey> }) {
  const wholeSection = flagged.has("lineItems");

  return (
    <div className={wholeSection ? "rounded-md border-2 border-amber-500 bg-amber-50 p-3" : ""}>
      <h2 className="text-lg font-semibold">
        Line items
        {wholeSection && <CheckThis />}
      </h2>
      {invoice.lineItems.length === 0 ? (
        <p className="mt-3"><NotFound flagged={wholeSection} /></p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-300 text-sm text-gray-600">
                <th className="px-2 py-2 text-left font-medium">Description</th>
                <th className="px-2 py-2 text-right font-medium">Qty</th>
                <th className="px-2 py-2 text-right font-medium">Unit price</th>
                <th className="px-2 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lineItems.map((item, i) => {
                const lineFlagged = flagged.has(`line-${i}`);
                const cell = (value: ReactNode | null) => value ?? <NotFound flagged={lineFlagged} />;
                return (
                  <tr key={i}>
                    <td className={cellClass(lineFlagged, "first", "left")}>
                      {cell(text(item.description))}
                      {lineFlagged && <div className="mt-1"><CheckThis /></div>}
                    </td>
                    <td className={cellClass(lineFlagged, "middle", "right")}>{cell(text(item.quantity))}</td>
                    <td className={cellClass(lineFlagged, "middle", "right")}>{cell(money(item.unitPrice))}</td>
                    <td className={cellClass(lineFlagged, "last", "right")}>{cell(money(item.amount))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Each group has a heading and an icon as well as a colour, so the status never relies on colour alone.
const CHECK_GROUPS: { status: CheckStatus; heading: string; icon: string; iconClass: string }[] = [
  { status: "review", heading: "Needs review", icon: "⚠", iconClass: "bg-amber-100 text-amber-900" },
  { status: "not_checked", heading: "Not checked", icon: "–", iconClass: "bg-gray-200 text-gray-700" },
  { status: "pass", heading: "Passed", icon: "✓", iconClass: "bg-green-100 text-green-900" },
];

function ChecksList({ checks }: { checks: Check[] }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">Checks</h2>
      {CHECK_GROUPS.map(({ status, heading, icon, iconClass }) => {
        const inGroup = checks.filter((c) => c.status === status);
        if (inGroup.length === 0) return null;
        return (
          <div key={status} className="mt-4">
            <h3 className="font-semibold text-gray-800">
              {heading} ({inGroup.length})
            </h3>
            <ul className="mt-2 space-y-2">
              {inGroup.map((check) => (
                <li key={check.id} className="flex gap-3 border-b border-gray-100 pb-2 last:border-b-0">
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${iconClass}`}
                  >
                    {icon}
                  </span>
                  <span>
                    <span className="font-medium">{check.label}:</span> {check.reason}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
