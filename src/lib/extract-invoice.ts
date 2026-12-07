import "server-only";

import { GEMINI_MODEL, getGeminiClient } from "@/lib/gemini";
import { invoiceJsonSchema, invoiceSchema, type Invoice } from "@/lib/invoice-schema";

const INSTRUCTIONS = `You read supplier invoices and copy their data into JSON.

Rules:
- Extract only what is printed on the invoice. Never guess or invent values.
- If a field is missing, unreadable or uncertain, return null.
- Copy dates exactly as printed into invoiceDateRaw and dueDateRaw. Only fill invoiceDate and dueDate (YYYY-MM-DD) if the date is unambiguous; otherwise return null for them.
- Write money values as plain numbers, with no currency symbols and no thousands separators.
- Do not calculate or correct totals. Copy what is printed, even if it looks wrong.
- Line items are the billed items only. Do not include subtotal, tax, discount or total rows as line items.`;

// Thrown when Gemini answered but the answer isn't usable, so the route can tell it apart from SDK/API errors.
export class ExtractionFormatError extends Error {}

export async function extractInvoice(
  data: Buffer,
  mimeType: string,
): Promise<Invoice> {
  const response = await getGeminiClient().models.generateContent({
    model: GEMINI_MODEL,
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

  const text = response.text;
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
