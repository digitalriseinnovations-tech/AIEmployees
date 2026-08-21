#!/usr/bin/env node
// Scans the `next build` output for the configured service-role key value
// (if provided) and for suspicious references to server-only variable
// names in the CLIENT bundle specifically, so an accidental leak is caught
// automatically instead of relying solely on a manual grep before release.
//
// Run via: npm run check:bundle-secrets
// Requires: a completed `npm run build` in this working directory.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const BUILD_DIR = join(process.cwd(), ".next");
const CLIENT_DIR = join(BUILD_DIR, "static");
const SERVER_ONLY_NAMES = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_DB_URL",
  "SUPABASE_ACCESS_TOKEN",
  "RESEND_API_KEY",
  "CRON_SECRET",
  "ANTHROPIC_API_KEY",
];

function walk(dir, files = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return files;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walk(full, files);
    } else if (/\.(js|mjs|cjs|html|json)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

function main() {
  const files = walk(BUILD_DIR);
  if (files.length === 0) {
    console.error(`No build output found under ${BUILD_DIR}. Run "npm run build" first.`);
    process.exit(1);
  }

  const secretValues = {
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    CRON_SECRET: process.env.CRON_SECRET,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  };
  const violations = [];

  for (const file of files) {
    const content = readFileSync(file, "utf8");

    for (const [name, value] of Object.entries(secretValues)) {
      if (value && content.includes(value)) {
        violations.push(`${file}: contains the literal ${name} value`);
      }
    }

    if (file.startsWith(CLIENT_DIR)) {
      for (const name of SERVER_ONLY_NAMES) {
        if (content.includes(name)) {
          violations.push(
            `${file}: references server-only variable name "${name}" in client-bundle output`,
          );
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error("Secret bundle check FAILED:");
    violations.forEach((v) => console.error(`  - ${v}`));
    process.exit(1);
  }

  const missingValues = Object.entries(secretValues)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missingValues.length > 0) {
    console.log(
      `Secret bundle check: ${missingValues.join(", ")} not set in this shell, so only the ` +
        "server-only-variable-NAME heuristic ran against client bundle output for those. This " +
        "does not prove no other secret leaked — re-run with the real keys set (never " +
        "committed) before a real release for the full literal-value check.",
    );
  } else {
    console.log(
      "Secret bundle check passed: no literal secret value or server-only variable name found " +
        "in client bundle output.",
    );
  }
}

main();
