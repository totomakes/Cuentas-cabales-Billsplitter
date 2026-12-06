/**
 * Loads .env (KEY=value lines) for local dev — Vercel injects env vars directly.
 *
 * This lives in its own module so it runs *before* anything that reads
 * process.env at import time (store.js picks its backend that way). ES module
 * bodies evaluate depth-first, so importing this first is what guarantees the
 * ordering; doing it inline at the top of app.js would be too late.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const envPath = path.join(ROOT, ".env");
// The test suite sets this so it can never reach the real database in your .env.
if (!process.env.CC_SKIP_DOTENV && fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
