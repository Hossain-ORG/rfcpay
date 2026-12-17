import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { serializeWebsite } from "@/lib/payments/serialize";
import { paymentIdParamSchema, updateWebsiteSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const input = updateWebsiteSchema.parse(await readJson(req));

    const website = await prisma.$transaction(async (tx) => {
      // Orders keep a copy of the address, so move the ones that use the website's old one along.
      // Otherwise "Send again" would keep calling an address that was just corrected.
      if (input.webhookUrl !== undefined) {
        const old = await tx.website.findUniqueOrThrow({ where: { id }, select: { webhookUrl: true } });
        if (old.webhookUrl && old.webhookUrl !== input.webhookUrl) {
          await tx.payment.updateMany({
            where: { websiteId: id, webhookUrl: old.webhookUrl },
            data: { webhookUrl: input.webhookUrl },
          });
          const waiting = { status: "PENDING" as const, url: old.webhookUrl, payment: { websiteId: id } };
          await tx.webhookDelivery.updateMany({
            where: waiting,
            data: input.webhookUrl ? { url: input.webhookUrl } : { status: "FAILED", lastError: "Webhook URL removed" },
          });
        }
      }
      return tx.website.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.domain !== undefined ? { domain: input.domain } : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
          ...(input.supportContacts !== undefined
            ? { supportContacts: input.supportContacts as unknown as Prisma.InputJsonValue }
            : {}),
          ...(input.webhookUrl !== undefined ? { webhookUrl: input.webhookUrl } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: { _count: { select: { payments: true, wallets: true } } },
      });
    });

    emitAdminUpdate("website");
    return NextResponse.json({ ok: true, website: serializeWebsite(website) });
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    await prisma.website.delete({ where: { id } });
    emitAdminUpdate("website");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
