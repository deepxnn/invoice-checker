import { InvoiceUpload } from "./invoice-upload";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold">Invoice Checker</h1>
      <p className="mt-4 text-lg">
        Upload a supplier invoice to check it before approval.
      </p>
      <InvoiceUpload />
    </main>
  );
}
