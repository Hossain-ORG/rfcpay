/**
 * Runs after `npm run build`. On Render it applies new database migrations, so a deploy can't go live
 * with code that expects columns the database does not have: if this fails, the deploy fails and the
 * old version keeps running. Anywhere else it does nothing, so a local build never touches a database.
 */
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const { RENDER, IS_PULL_REQUEST, MIGRATE_ON_BUILD } = process.env;
const wanted = MIGRATE_ON_BUILD ? MIGRATE_ON_BUILD === "true" : RENDER === "true" && IS_PULL_REQUEST !== "true";

if (!wanted) {
  console.log("[migrate] skipped (not a deploy). Run `npm run db:deploy` to apply migrations by hand.");
  process.exit(0);
}
if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set for the build.");
  process.exit(1);
}

/**
 * `prisma migrate deploy` holds a Postgres advisory lock, which does not work through Neon's PgBouncer
 * pooler: there it waits and fails with P1002 ("reached but timed out"). Migrate over the direct
 * connection instead: DIRECT_URL if set, else DATABASE_URL with Neon's "-pooler" removed from the host.
 */
function migrationUrl() {
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  try {
    const url = new URL(process.env.DATABASE_URL);
    url.hostname = url.hostname.replace("-pooler.", ".");
    return url.toString();
  } catch {
    return process.env.DATABASE_URL;
  }
}
const env = { ...process.env, DATABASE_URL: migrationUrl() };

// A sleeping Neon database can refuse the first connection.
for (let attempt = 1; attempt <= 3; attempt++) {
  const { status } = spawnSync("npx prisma migrate deploy", { stdio: "inherit", shell: true, env });
  if (status === 0) process.exit(0);
  console.error(`[migrate] attempt ${attempt} of 3 failed`);
  if (attempt < 3) await sleep(5000);
}
process.exit(1);
