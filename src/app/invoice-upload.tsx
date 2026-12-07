"use client";

import { useState, type FormEvent, type ReactNode } from "react";

import type { Invoice } from "@/lib/invoice-schema";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; invoice: Invoice };

export function InvoiceUpload() {
  const [state, setState] = useState<State>({ status: "idle" });
  const loading = state.status === "loading";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setState({ status: "error", message: "Please choose an invoice file to upload." });
      return;
    }

    setState({ status: "loading" });
    try {
      const res = await fetch("/api/extract", { method: "POST", body: formData });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.invoice) {
        setState({
          status: "error",
          message: body?.error ?? "Something went wrong while reading the invoice. Please try again.",
        });
        return;
      }
      setState({ status: "done", invoice: body.invoice });
    } catch {
      setState({
        status: "error",
        message: "Couldn't reach the server. Check your connection and try again.",
      });
    }
  }

  return (
    <div className="mt-8">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <input
          type="file"
          name="file"
          accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp"
          disabled={loading}
          className="text-sm file:mr-3 file:rounded file:border file:border-gray-300 file:bg-white file:px-3 file:py-1.5 file:text-sm"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          Check invoice
        </button>
      </form>

      <div aria-live="polite" className="mt-6">
        {loading && <p className="text-gray-600">Reading invoice…</p>}
        {state.status === "error" && (
          <p className="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-800">
            {state.message}
          </p>
        )}
      </div>

      {state.status === "done" && <InvoiceDetails invoice={state.invoice} />}
    </div>
  );
}

function NotFound() {
  return <span className="text-gray-400 italic">Not found</span>;
}

function show(value: string | number | null): ReactNode {
  return value === null || value === "" ? <NotFound /> : value;
}

function money(value: number | null): ReactNode {
  return value === null
    ? <NotFound />
    : value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function InvoiceDetails({ invoice }: { invoice: Invoice }) {
  const fields: [string, ReactNode][] = [
    ["Vendor", show(invoice.vendorName)],
    ["Invoice number", show(invoice.invoiceNumber)],
    ["Invoice date (as printed)", show(invoice.invoiceDateRaw)],
    ["Invoice date (read as)", show(invoice.invoiceDate)],
    ["Due date (as printed)", show(invoice.dueDateRaw)],
    ["Due date (read as)", show(invoice.dueDate)],
    ["Currency", show(invoice.currency)],
  ];

  const totals: [string, ReactNode][] = [
    ["Subtotal", money(invoice.subtotal)],
    ["Tax", money(invoice.tax)],
    ["Total", money(invoice.total)],
  ];

  return (
    <section className="mt-8 space-y-8">
      <div>
        <h2 className="text-lg font-semibold">Extracted details</h2>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {fields.map(([label, value]) => (
              <tr key={label} className="border-b border-gray-200">
                <th className="w-1/2 py-2 pr-4 text-left font-medium text-gray-600">{label}</th>
                <td className="py-2">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h2 className="text-lg font-semibold">Line items</h2>
        {invoice.lineItems.length === 0 ? (
          <p className="mt-3 text-sm"><NotFound /></p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-gray-300 text-left text-gray-600">
                <th className="py-2 pr-4 font-medium">Description</th>
                <th className="py-2 pr-4 text-right font-medium">Qty</th>
                <th className="py-2 pr-4 text-right font-medium">Unit price</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lineItems.map((item, i) => (
                <tr key={i} className="border-b border-gray-200">
                  <td className="py-2 pr-4">{show(item.description)}</td>
                  <td className="py-2 pr-4 text-right">{show(item.quantity)}</td>
                  <td className="py-2 pr-4 text-right">{money(item.unitPrice)}</td>
                  <td className="py-2 text-right">{money(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <h2 className="text-lg font-semibold">Totals</h2>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {totals.map(([label, value]) => (
              <tr key={label} className="border-b border-gray-200">
                <th className="w-1/2 py-2 pr-4 text-left font-medium text-gray-600">{label}</th>
                <td className="py-2 text-right">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
