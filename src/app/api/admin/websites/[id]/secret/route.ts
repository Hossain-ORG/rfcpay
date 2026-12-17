import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { newWebhookSecret } from "@/lib/payments/webhook";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Gives the website a new webhook secret. The old one stops working at once. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const webhookSecret = newWebhookSecret();
    await prisma.website.update({ where: { id }, data: { webhookSecret } });
    emitAdminUpdate("website");
    return NextResponse.json({ ok: true, webhookSecret }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
