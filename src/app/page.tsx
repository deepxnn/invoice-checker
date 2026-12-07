import { InvoiceUpload } from "./invoice-upload";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Check an invoice</h1>
      <p className="mt-2 text-gray-700">
        Upload a supplier invoice to check it before approval.
      </p>
      <InvoiceUpload />
    </main>
  );
}
