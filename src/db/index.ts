import "server-only";

import { neon } from "@neondatabase/serverless";
import { eq, or } from "drizzle-orm";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

import type { PastUpload } from "@/lib/duplicate-check";
import { withTimeout } from "@/lib/with-timeout";

import { invoices } from "./schema";

export class MissingDatabaseUrlError extends Error {}

// The clerk shouldn't wait on a slow or hanging database just for the duplicate check.
const LOOKUP_TIMEOUT_MS = 5_000;

let db: NeonHttpDatabase | undefined;

// HTTP rather than WebSockets: Drizzle's Neon guide recommends it for single, non-interactive queries,
// which is all we run. Created lazily so a missing URL fails the duplicate check, not the build.
function getDb(): NeonHttpDatabase {
  if (db) return db;
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new MissingDatabaseUrlError("DATABASE_URL is not set.");
  db = drizzle({ client: neon(url) });
  return db;
}

// Only rows that could match: rule (a) needs the same file, rules (b) and (c) the same vendor.
export async function findPossibleDuplicates(fileHash: string, vendorKey: string | null): Promise<PastUpload[]> {
  const where = vendorKey === null
    ? eq(invoices.fileHash, fileHash)
    : or(eq(invoices.fileHash, fileHash), eq(invoices.vendorKey, vendorKey));
  const query = getDb()
    .select({
      fileHash: invoices.fileHash,
      vendorKey: invoices.vendorKey,
      invoiceNumberKey: invoices.invoiceNumberKey,
      invoiceDate: invoices.invoiceDate,
      totalCents: invoices.totalCents,
      invoiceNumber: invoices.invoiceNumber,
      uploadedAt: invoices.uploadedAt,
    })
    .from(invoices)
    .where(where);
  // Drizzle's Neon HTTP driver has no per-query timeout. A lookup that loses the race is only a read,
  // so leaving it to finish in the background is harmless.
  return withTimeout(Promise.resolve(query), LOOKUP_TIMEOUT_MS);
}

export async function saveUpload(row: typeof invoices.$inferInsert): Promise<void> {
  await getDb().insert(invoices).values(row);
}
