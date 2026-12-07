import { existsSync } from "node:fs";

import { defineConfig } from "drizzle-kit";

// Next.js reads .env.local but drizzle-kit doesn't; Node's built-in loader avoids adding dotenv.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// drizzle-kit's own message for this ("url or host required") doesn't say where to set it.
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");

export default defineConfig({
  out: "./drizzle",
  schema: "./src/db/schema.ts",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
