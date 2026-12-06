import { connection } from "next/server";

// Matches the placeholder in .env.local, so an unfilled key reports false.
const PLACEHOLDER = "paste_your_key_here";

// Never return or log the key itself, only whether it is loaded.
export async function GET() {
  // Without this, Cache Components would prerender this route at build time
  // and freeze the build-time key status.
  await connection();

  const key = process.env.GEMINI_API_KEY?.trim();
  const geminiKeyLoaded = Boolean(key) && key !== PLACEHOLDER;

  return Response.json({ ok: true, geminiKeyLoaded });
}
