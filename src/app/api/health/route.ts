import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public health check for uptime monitors and the host's health probe.
 * Returns 200 when the app and the database answer, 503 when the database does not.
 */
export async function GET() {
  const started = Date.now();
  let database: "ok" | "error" = "ok";
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = "error";
  }
  const ok = database === "ok";
  return NextResponse.json(
    {
      status: ok ? "ok" : "error",
      database,
      uptimeSeconds: Math.round(process.uptime()),
      responseTimeMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
