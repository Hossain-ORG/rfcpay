import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { qrUploadUrl } from "@/lib/payments/config";
import { readImage } from "@/lib/payments/images";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function findWallet(ctx: { params: Promise<{ id: string }> }) {
  const id = paymentIdParamSchema.parse((await ctx.params).id);
  return prisma.mfsWallet.findUniqueOrThrow({ where: { id } });
}

/** Body: the raw image file. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { method, number } = await findWallet(ctx);
    const image = await readImage(req);
    if (image instanceof NextResponse) return image;

    const [, qr] = await prisma.$transaction([
      prisma.qrImage.deleteMany({ where: { method, number } }),
      prisma.qrImage.create({ data: { method, number, ...image }, select: { id: true } }),
    ]);
    emitAdminUpdate("wallet");
    return NextResponse.json({ ok: true, qrUrl: qrUploadUrl(qr.id) });
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { method, number } = await findWallet(ctx);
    await prisma.qrImage.deleteMany({ where: { method, number } });
    emitAdminUpdate("wallet");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
