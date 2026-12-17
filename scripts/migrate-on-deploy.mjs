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

// A sleeping Neon database can refuse the first connection.
for (let attempt = 1; attempt <= 3; attempt++) {
  const { status } = spawnSync("npx prisma migrate deploy", { stdio: "inherit", shell: true });
  if (status === 0) process.exit(0);
  console.error(`[migrate] attempt ${attempt} of 3 failed`);
  if (attempt < 3) await sleep(5000);
}
process.exit(1);
