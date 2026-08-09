import { defineConfig } from "vitest/config";
import path from "node:path";
import fs from "node:fs";

/**
 * Minimal .env.local loader for the test process, since Vitest does not
 * load Next.js-style env files into process.env by itself. No `dotenv`
 * dependency is added — this is a deliberately small parser (values with
 * `=` in them, quoted values, and comments are handled; nothing more
 * exotic is needed for this project's env files).
 */
function loadDotEnvLocal() {
  const envPath = path.resolve(__dirname, ".env.local");
  if (!fs.existsSync(envPath)) return;

  const contents = fs.readFileSync(envPath, "utf8");
  for (const line of contents.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnvLocal();

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // The tenancy suites hit a real, shared hosted Supabase project (Auth
    // admin API + Postgres), not a mock. Running test files in parallel
    // was observed to cause intermittent failures under concurrent
    // createUser/signInWithPassword load (diagnosed as environmental —
    // sequential execution was 100% reliable across repeated runs).
    // Running files sequentially trades a few seconds of suite time for
    // deterministic results against a live external service.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      "server-only": path.resolve(__dirname, "tests/setup/server-only-stub.ts"),
    },
  },
});
