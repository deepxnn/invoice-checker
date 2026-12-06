@AGENTS.md

# Invoice Checker: rules for every session

## Purpose
Help a council clerk decide which supplier invoices are safe to approve and which need a human look.

## Rules
- **The AI only extracts data.** Gemini reads the invoice and returns fields. Our own TypeScript code decides whether to trust that data. Never let the model decide approval.
- **Flag, don't auto-reject.** Every flag must have a clear, human-readable reason. A human makes the final call.
- **The Gemini API key stays server-side only.** Read it only in server code (route handlers, server-only modules). Never use a `NEXT_PUBLIC_` prefix. Never read it in a client component. Never commit secrets. Never print or log the key.
- **Keep it simple.** This is a 4–6 hour prototype. Ask before adding any new dependency.
- **Explain every change in plain language**, and list the files changed.
- **Comments explain why, not what.** Don't add comments that restate the code.
