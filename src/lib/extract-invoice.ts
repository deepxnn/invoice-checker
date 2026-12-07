import "server-only";

import { GEMINI_FALLBACK_MODEL, GEMINI_MODEL, getGeminiClient } from "@/lib/gemini";
import { invoiceJsonSchema, invoiceSchema, type Invoice } from "@/lib/invoice-schema";
import { isUsageLimit, quotaSummary, shouldTryBackup } from "@/lib/model-fallback";

const INSTRUCTIONS = `You read supplier invoices and copy their data into JSON.

Rules:
- Extract only what is printed on the invoice. Never guess or invent values.
- If a field is missing, unreadable or uncertain, return null.
- Copy dates exactly as printed into invoiceDateRaw and dueDateRaw. Only fill invoiceDate and dueDate (YYYY-MM-DD) if the date is unambiguous; otherwise return null for them.
- Write money values as plain numbers, with no currency symbols and no thousands separators.
- Do not calculate or correct totals. Copy what is printed, even if it looks wrong.
- Line items are the billed items, plus any discount or credit rows. Write a discount or credit as a line item with a negative amount.
- Do not include subtotal, tax or total rows as line items.`;

// Thrown when Gemini answered but the answer isn't usable, so the route can tell it apart from SDK/API errors.
export class ExtractionFormatError extends Error {}

export type Extraction = {
  invoice: Invoice;
  // Which model actually read the invoice, so the clerk can see when the backup was used.
  model: string;
  usedFallback: boolean;
};

// One call to the main model, and at most one to the backup if Google was overloaded, too slow, or at
// the main model's usage limit. Any other error (bad request, unusable answer) is thrown as is.
// When the backup also fails, its error is the one thrown, so the clerk's message reflects the last attempt.
export async function extractInvoice(data: Buffer, mimeType: string): Promise<Extraction> {
  try {
    return { invoice: await extractWith(GEMINI_MODEL, data, mimeType), model: GEMINI_MODEL, usedFallback: false };
  } catch (err) {
    if (!shouldTryBackup(err)) throw err;
    const why = isUsageLimit(err) ? "was at its usage limit" : "was overloaded or timed out";
    console.warn(`[extract] ${GEMINI_MODEL} ${why}; trying ${GEMINI_FALLBACK_MODEL}.`);
  }
  return {
    invoice: await extractWith(GEMINI_FALLBACK_MODEL, data, mimeType),
    model: GEMINI_FALLBACK_MODEL,
    usedFallback: true,
  };
}

// Logged so we can learn from real 429s which quota ran out (per minute or per day, per model or shared).
function logUsageLimit(model: string, err: unknown) {
  if (isUsageLimit(err)) console.warn(`[extract] 429 from ${model}: ${quotaSummary(err)}.`);
}

async function extractWith(model: string, data: Buffer, mimeType: string): Promise<Invoice> {
  let response;
  try {
    response = await requestExtraction(model, data, mimeType);
  } catch (err) {
    logUsageLimit(model, err);
    throw err;
  }
  return parseExtraction(response.text);
}

function requestExtraction(model: string, data: Buffer, mimeType: string) {
  return getGeminiClient().models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data: data.toString("base64") } },
          { text: "Extract the invoice data from this document." },
        ],
      },
    ],
    config: {
      systemInstruction: INSTRUCTIONS,
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: invoiceJsonSchema,
    },
  });
}

function parseExtraction(text: string | undefined): Invoice {
  if (!text) {
    throw new ExtractionFormatError("Gemini returned an empty response.");
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ExtractionFormatError("Gemini returned text that is not valid JSON.");
  }

  const result = invoiceSchema.safeParse(json);
  if (!result.success) {
    const fields = result.error.issues.map((i) => i.path.join(".") || "(root)");
    throw new ExtractionFormatError(
      `Gemini's response did not match the invoice schema (fields: ${[...new Set(fields)].join(", ")}).`,
    );
  }

  return result.data;
}
