import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// The Prisma CLI no longer reads .env by itself. Variables that are already set win over the file.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Empty is fine for `prisma generate`, which needs no database.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
