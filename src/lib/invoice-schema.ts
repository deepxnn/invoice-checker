import { z } from "zod";

// Money is a plain number so later checks can do arithmetic without parsing symbols.
const money = z.number().nullable();

// Only a real YYYY-MM-DD date survives; anything else (e.g. 2026-02-30) becomes null instead of
// rejecting the whole extraction. The *Raw field keeps what was printed so the clerk can still see it.
const isoDate = z.iso.date().nullable().catch(null);

export const lineItemSchema = z.object({
  description: z.string().nullable(),
  quantity: z.number().nullable(),
  unitPrice: money,
  amount: money,
});

export const invoiceSchema = z.object({
  vendorName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceDateRaw: z
    .string()
    .nullable()
    .describe("The invoice date exactly as printed."),
  invoiceDate: isoDate.describe(
    "The invoice date as YYYY-MM-DD, only if unambiguous; otherwise null.",
  ),
  dueDateRaw: z
    .string()
    .nullable()
    .describe("The due date exactly as printed."),
  dueDate: isoDate.describe(
    "The due date as YYYY-MM-DD, only if unambiguous; otherwise null.",
  ),
  currency: z
    .string()
    .nullable()
    .describe(
      'ISO currency code such as "USD", "GBP", "EUR" or "INR", only if shown or clearly implied by a symbol.',
    ),
  lineItems: z
    .array(lineItemSchema)
    .describe(
      "Billed items, plus discount or credit rows as items with a negative amount. Exclude subtotal, tax and total rows.",
    ),
  subtotal: money,
  tax: money,
  total: money,
});

export type Invoice = z.infer<typeof invoiceSchema>;
export type LineItem = z.infer<typeof lineItemSchema>;

// Generated from the Zod schema so the model's response shape and our validation can't drift apart.
// "$schema", "pattern" and "default" (added by .catch) are stripped because they aren't on
// Gemini's supported keyword list; Zod still applies them when we validate the response.
export const invoiceJsonSchema = z.toJSONSchema(invoiceSchema, {
  override: (ctx) => {
    delete ctx.jsonSchema.$schema;
    delete ctx.jsonSchema.pattern;
    delete ctx.jsonSchema.default;
  },
});
