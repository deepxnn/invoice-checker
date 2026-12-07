import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Invoice Checker",
  description: "Check supplier invoices before approval.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <header className="border-b border-gray-200 bg-white">
          <div className="mx-auto w-full max-w-6xl px-6 py-5">
            <p className="text-xl font-semibold tracking-tight text-gray-900">Invoice Checker</p>
            <p className="mt-1 text-sm text-gray-600">
              Checks supplier invoices before approval. AI reads the invoice; the checks decide what needs a human look.
            </p>
          </div>
        </header>
        <div className="flex-1">{children}</div>
        <footer className="border-t border-gray-200 bg-white">
          <p className="mx-auto w-full max-w-6xl px-6 py-5 text-sm text-gray-600">
            Prototype for a take-home challenge. Sample invoices only. A person always makes the final approval decision.
          </p>
        </footer>
      </body>
    </html>
  );
}
