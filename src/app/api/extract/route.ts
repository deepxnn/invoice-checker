import { ApiError } from "@google/genai";

import { ExtractionFormatError, extractInvoice } from "@/lib/extract-invoice";
import { MissingApiKeyError } from "@/lib/gemini";
import { runTrustChecks } from "@/lib/trust-checks";

const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

// Vercel rejects request bodies above ~4.5 MB, so cap below that with room for form overhead.
const MAX_BYTES = 4 * 1024 * 1024;

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

// The server's local date. On Vercel that's UTC, which can be a day off from the council's date;
// the future-date check allows one day of grace for that.
function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return error("Please upload an invoice file.", 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return error("Please choose an invoice file to upload.", 400);
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return error("This file type isn't supported. Please upload a PDF, PNG, JPG or WEBP file.", 400);
  }
  if (file.size > MAX_BYTES) {
    return error("This file is too large. The maximum size is 4 MB.", 413);
  }

  try {
    const data = Buffer.from(await file.arrayBuffer());
    const invoice = await extractInvoice(data, file.type);
    // Checks run on our side after extraction, so the model never sees or shapes the verdict.
    const checks = runTrustChecks(invoice, todayIso());
    return Response.json({ invoice, checks });
  } catch (err) {
    // Log only our own short messages or the HTTP status; raw SDK errors can echo request details.
    if (err instanceof MissingApiKeyError) {
      console.error("[extract] Gemini API key is not configured.");
      return error("The invoice reader isn't set up on the server yet. Please contact support.", 500);
    }
    if (err instanceof ApiError) {
      console.error(`[extract] Gemini API error, status ${err.status}.`);
      // 503 is Gemini's "model overloaded" answer; to the clerk it's the same as a rate limit.
      if (err.status === 429 || err.status === 503) {
        return error("The AI service is busy. Please wait a minute and try again.", 429);
      }
      return error("The AI service couldn't read this invoice right now. Please try again later.", 502);
    }
    if (err instanceof ExtractionFormatError) {
      console.error(`[extract] ${err.message}`);
      return error("The AI service returned data we couldn't use. Please try again, or check the invoice by hand.", 502);
    }
    // The error name (e.g. AbortError on timeout) is enough to diagnose without leaking request details.
    console.error(`[extract] Unexpected error during extraction: ${err instanceof Error ? err.name : typeof err}.`);
    return error("Something went wrong while reading the invoice. Please try again.", 500);
  }
}
