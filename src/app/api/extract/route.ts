import { createHash } from "node:crypto";

import { ApiError } from "@google/genai";

import { findPossibleDuplicates, MissingDatabaseUrlError, saveUpload } from "@/db";
import { checkDuplicates, DUPLICATES_NOT_CHECKED, duplicateFields } from "@/lib/duplicate-check";

import { ExtractionFormatError, extractInvoice } from "@/lib/extract-invoice";
import { MissingApiKeyError } from "@/lib/gemini";
import { isOverloadedOrTimedOut } from "@/lib/model-fallback";
import type { Invoice } from "@/lib/invoice-schema";
import { overallResult, runTrustChecks, type Check, type TrustResult } from "@/lib/trust-checks";

const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

// Worst case: main model times out (30 s), backup runs its full 30 s, then the duplicate lookup (≤5 s) and
// save. 90 s covers that with margin; Vercel Hobby allows up to 300 s.
export const maxDuration = 90;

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

// The database only adds the duplicate check; if it's down the clerk still gets every other check.
async function withDuplicateCheck(invoice: Invoice, fileHash: string, trust: TrustResult): Promise<TrustResult> {
  const fields = duplicateFields(invoice, fileHash);

  let duplicate: Check;
  try {
    const past = await findPossibleDuplicates(fields.fileHash, fields.vendorKey);
    duplicate = checkDuplicates(fields, past);
  } catch (err) {
    logDatabaseError("load past uploads", err);
    // Skip the save too: if the lookup just failed, a second call would most likely fail and add another wait.
    return withCheck(trust, DUPLICATES_NOT_CHECKED);
  }

  const result = withCheck(trust, duplicate);
  try {
    // Saved even when flagged, so a later upload is still compared against this one.
    await saveUpload({
      ...fields,
      vendorName: invoice.vendorName,
      invoiceNumber: invoice.invoiceNumber,
      currency: invoice.currency,
      overallResult: result.overall,
    });
  } catch (err) {
    logDatabaseError("save this upload", err);
  }
  return result;
}

function withCheck(trust: TrustResult, extra: Check): TrustResult {
  const checks = [...trust.checks, extra];
  return { overall: overallResult(checks), checks };
}

// Never logs the driver's message: it can contain the connection string.
function logDatabaseError(action: string, err: unknown) {
  const detail = err instanceof MissingDatabaseUrlError
    ? "DATABASE_URL is not set"
    : err instanceof Error ? err.name : typeof err;
  console.error(`[extract] Couldn't ${action} (${detail}).`);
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
    const { invoice, model, usedFallback } = await extractInvoice(data, file.type);
    // Checks run on our side after extraction, so the model never sees or shapes the verdict.
    const trust = runTrustChecks(invoice, todayIso());
    const fileHash = createHash("sha256").update(data).digest("hex");
    const checks = await withDuplicateCheck(invoice, fileHash, trust);
    return Response.json({ invoice, checks, model: { name: model, usedFallback } });
  } catch (err) {
    // Log only our own short messages or the HTTP status; raw SDK errors can echo request details.
    if (err instanceof MissingApiKeyError) {
      console.error("[extract] Gemini API key is not configured.");
      return error("The invoice reader isn't set up on the server yet. Please contact support.", 500);
    }
    // Overload, timeout and 429 on the main model always go to the backup, so from here on the error is
    // the backup's. Its failure picks the message: usage-limit only if the backup also hit a 429.
    if (isOverloadedOrTimedOut(err)) {
      console.error(`[extract] Both models were overloaded or timed out (${err instanceof ApiError ? `status ${err.status}` : (err as Error).name}).`);
      return error("Google's AI service is overloaded right now. Please try again in a few minutes.", 503);
    }
    if (err instanceof ApiError) {
      console.error(`[extract] Gemini API error, status ${err.status}.`);
      if (err.status === 429) {
        return error("We've reached the AI service's usage limit. Please try again later.", 429);
      }
      return error("The AI service couldn't read this invoice right now. Please try again later.", 502);
    }
    if (err instanceof ExtractionFormatError) {
      console.error(`[extract] ${err.message}`);
      return error("The AI service returned data we couldn't use. Please try again, or check the invoice by hand.", 502);
    }
    // The error name is enough to diagnose without leaking request details.
    console.error(`[extract] Unexpected error during extraction: ${err instanceof Error ? err.name : typeof err}.`);
    return error("Something went wrong while reading the invoice. Please try again.", 500);
  }
}
