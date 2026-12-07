// Resets test data: deletes every saved upload. Run with `npm run db:clear`.
// Plain JS with raw SQL so it runs on Node alone, without a TypeScript runner.
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL?.trim();
if (!url) {
  console.error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");
  process.exit(1);
}

try {
  const deleted = await neon(url)`DELETE FROM invoices RETURNING id`;
  console.log(`Deleted ${deleted.length} saved upload${deleted.length === 1 ? "" : "s"}.`);
} catch (err) {
  // Only the error name, as the driver's message can include connection details.
  console.error(`Couldn't clear the invoices table (${err instanceof Error ? err.name : typeof err}).`);
  process.exit(1);
}
