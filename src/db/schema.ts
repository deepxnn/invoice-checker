import { date, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// One row per successfully extracted upload, kept so later uploads can be compared against it.
export const invoices = pgTable(
  "invoices",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    fileHash: text("file_hash").notNull(),
    vendorName: text("vendor_name"),
    vendorKey: text("vendor_key"),
    invoiceNumber: text("invoice_number"),
    invoiceNumberKey: text("invoice_number_key"),
    // Kept as the YYYY-MM-DD string so it can't shift a day across time zones.
    invoiceDate: date("invoice_date", { mode: "string" }),
    // Whole cents, so comparing totals never hits floating-point rounding.
    totalCents: integer("total_cents"),
    currency: text("currency"),
    overallResult: text("overall_result").notNull(),
  },
  // The duplicate lookup searches by exactly these two columns.
  (t) => [index("invoices_vendor_key_idx").on(t.vendorKey), index("invoices_file_hash_idx").on(t.fileHash)],
);
