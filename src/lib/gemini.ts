import "server-only";

import { GoogleGenAI } from "@google/genai";

// Stable, free-tier, accepts PDF and images, supports structured output.
// Source: https://aistudio.google.com/docs/models/gemini-3.6-flash
// Not gemini-3.8-flash: it returned 503 "high demand" on every call during testing on 7 Dec 2026.
export const GEMINI_MODEL = "gemini-3.6-flash";

// Backup for when the main model is overloaded, times out or hits its usage limit (429).
// Added after 3.6 returned 503 "high demand" repeatedly on 7 Dec 2026.
export const GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";

// Same placeholder as .env.local and the health route, so an unfilled key fails clearly.
const PLACEHOLDER = "paste_your_key_here";

// A distinct class so the route can show a "not configured" message without inspecting text.
export class MissingApiKeyError extends Error {}

let client: GoogleGenAI | undefined;

// Created lazily so a missing key fails the request, not the build.
export function getGeminiClient(): GoogleGenAI {
  if (client) return client;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === PLACEHOLDER) {
    throw new MissingApiKeyError(
      "GEMINI_API_KEY is not set. Add it to .env.local (see .env.example).",
    );
  }

  client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      // The SDK otherwise retries up to 5 times with up to 60 s backoff and no overall
      // timeout, leaving the clerk on "Reading invoice…" for minutes instead of seeing an error.
      // 30 s per call keeps the worst case (main model times out, then the backup) around a minute.
      timeout: 30_000,
      retryOptions: { attempts: 1 },
    },
  });
  return client;
}
