# Development log

## 6 Dec 2026 – Step 1: Project setup

- Created a Next.js app (App Router, TypeScript, Tailwind, ESLint, `src/` folder, `@/*` import alias, npm) with `create-next-app`.
- Set `.gitignore` to ignore `.env`, `.env.local` and all `.env*.local` files, with an exception so `.env.example` can be committed.
- Added `.env.local` with a placeholder Gemini key (not committed) and `.env.example` (committed) showing which variable is needed.
- Added a test route at `/api/health` that reports whether the Gemini key is loaded, without ever returning or logging the key.
- Replaced the default home page with a simple placeholder and removed the demo images from `public/`.
- Added `CLAUDE.md` with the project rules (AI extracts, our code decides, a human approves; key stays server-side).
- Ran `git init`. Nothing committed yet.
