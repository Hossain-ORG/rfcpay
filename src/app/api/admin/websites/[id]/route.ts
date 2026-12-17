import { NextResponse } from "next/server";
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

    const website = await prisma.website.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.domain !== undefined ? { domain: input.domain ?? null } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl ?? null } : {}),
        ...(input.supportNumber !== undefined ? { supportNumber: input.supportNumber ?? null } : {}),
        ...(input.webhookUrl !== undefined ? { webhookUrl: input.webhookUrl ?? null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: { _count: { select: { payments: true, wallets: true } } },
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
