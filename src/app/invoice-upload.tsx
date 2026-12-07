"use client";

import { useEffect, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";

import type { Invoice } from "@/lib/invoice-schema";
import type { TrustResult } from "@/lib/trust-checks";

import { Results, type ModelUsed } from "./results";

type Selected = { file: File; url: string };

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; invoice: Invoice; checks: TrustResult; model: ModelUsed };

export function InvoiceUpload() {
  const [selected, setSelected] = useState<Selected | null>(null);
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const loading = state.status === "loading";

  // Frees the browser's in-memory copy of the previous file once it's replaced or cleared.
  useEffect(() => {
    if (!selected) return;
    const { url } = selected;
    return () => URL.revokeObjectURL(url);
  }, [selected]);

  function chooseFile(file: File | undefined) {
    setSelected(file ? { file, url: URL.createObjectURL(file) } : null);
    if (state.status === "error") setState({ status: "idle" });
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    chooseFile(event.target.files?.[0]);
  }

  // A dropped file goes through the same server-side type and size checks as a chosen one.
  function handleDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    if (!loading) setDragging(true);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (!loading) chooseFile(event.dataTransfer.files?.[0]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      setState({ status: "error", message: "Please choose an invoice file to upload." });
      return;
    }

    const formData = new FormData();
    formData.append("file", selected.file);

    setState({ status: "loading" });
    try {
      const res = await fetch("/api/extract", { method: "POST", body: formData });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.invoice || !body?.checks || !body?.model) {
        setState({
          status: "error",
          message: body?.error ?? "Something went wrong while reading the invoice. Please try again.",
        });
        return;
      }
      setState({ status: "done", invoice: body.invoice, checks: body.checks, model: body.model });
    } catch {
      setState({
        status: "error",
        message: "Couldn't reach the server. Check your connection and try again.",
      });
    }
  }

  function reset() {
    setSelected(null);
    setState({ status: "idle" });
    window.scrollTo({ top: 0 });
  }

  if (state.status === "done" && selected) {
    return (
      <Results
        invoice={state.invoice}
        result={state.checks}
        model={state.model}
        file={selected.file}
        fileUrl={selected.url}
        onReset={reset}
      />
    );
  }

  return (
    <div className="mt-8 max-w-2xl">
      <form onSubmit={handleSubmit} className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-gray-900">Upload invoice</h2>
        {/* The real input is visually hidden; the whole drop zone is its label, so click and keyboard both open it. */}
        <label
          onDragOver={handleDragOver}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`mt-4 flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600 ${
            dragging ? "border-blue-600 bg-blue-50" : "border-gray-300 bg-gray-50"
          } ${loading ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-gray-400 hover:bg-gray-100"}`}
        >
          <span className="font-medium text-gray-900">
            Drag an invoice here, or <span className="text-blue-700 underline">choose a file</span>
          </span>
          <span className="mt-1 text-sm text-gray-600">PDF, PNG, JPG or WEBP, up to 4 MB</span>
          <input
            type="file"
            name="file"
            accept="application/pdf,image/png,image/jpeg,image/webp,.pdf,.png,.jpg,.jpeg,.webp"
            disabled={loading}
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>

        <p className="mt-4 min-w-0 truncate text-sm">
          <span className="text-gray-600">Selected file: </span>
          <span className={selected ? "font-medium text-gray-900" : "text-gray-500"}>
            {selected ? selected.file.name : "None yet"}
          </span>
        </p>

        <button
          type="submit"
          disabled={loading}
          className="mt-5 rounded-md bg-gray-900 px-5 py-2.5 font-medium text-white hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Checking…" : "Check invoice"}
        </button>
      </form>

      <div aria-live="polite" className="mt-6">
        {loading && <p className="text-gray-700">Reading the invoice… this can take up to a minute.</p>}
        {state.status === "error" && (
          <p className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-red-900">
            {state.message}
          </p>
        )}
      </div>
    </div>
  );
}
