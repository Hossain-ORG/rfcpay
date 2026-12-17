import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { serializeWebsite } from "@/lib/payments/serialize";
import { createWebsiteSchema } from "@/lib/payments/validation";
import { newWebhookSecret } from "@/lib/payments/webhook";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const websites = await prisma.website.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { payments: true, wallets: true } } },
    });
    return NextResponse.json({ websites: websites.map(serializeWebsite) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

export async function POST(req: Request) {
  try {
    const input = createWebsiteSchema.parse(await readJson(req));
    const apiKey = `mfs_live_${randomBytes(18).toString("hex")}`;

    const website = await prisma.website.create({
      data: {
        name: input.name,
        domain: input.domain,
        logoUrl: input.logoUrl,
        supportContacts: input.supportContacts as unknown as Prisma.InputJsonValue,
        webhookUrl: input.webhookUrl,
        webhookSecret: newWebhookSecret(),
        apiKey,
      },
      include: { _count: { select: { payments: true, wallets: true } } },
    });

    emitAdminUpdate("website");
    return NextResponse.json({ ok: true, website: serializeWebsite(website) }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}
