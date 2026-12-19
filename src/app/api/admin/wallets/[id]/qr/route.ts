import { NextResponse } from "next/server";
import type { MfsWallet } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { CloudinaryError, CloudinaryNotConfiguredError, deleteImages, uploadImage } from "@/lib/cloudinary";
import { jsonError } from "@/lib/http";
import { readImage } from "@/lib/payments/images";
import { walletQrs } from "@/lib/payments/qr";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `?amount=500`: the QR for that amount only. No amount: the QR for any other amount. */
const amountSchema = z.coerce
  .number("Amount must be a number.")
  .positive("Amount must be positive.")
  .max(1_000_000, "Amount is too large.")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Amount can have at most 2 decimal places.");

function amountParam(req: Request): string | null {
  const raw = new URL(req.url).searchParams.get("amount")?.trim();
  return raw ? amountSchema.parse(raw).toFixed(2) : null;
}

async function findWallet(ctx: { params: Promise<{ id: string }> }) {
  const id = paymentIdParamSchema.parse((await ctx.params).id);
  return prisma.mfsWallet.findUniqueOrThrow({ where: { id } });
}

async function listQrs(wallet: Pick<MfsWallet, "method" | "number">) {
  const rows = await prisma.qrImage.findMany({
    where: { method: wallet.method, number: wallet.number },
    select: { id: true, method: true, number: true, amount: true, url: true },
  });
  return walletQrs(rows, wallet);
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json({ qrs: await listQrs(await findWallet(ctx)) });
  } catch (e) {
    return jsonError(e);
  }
}

/** Body: the raw image file. Uploads to Cloudinary and replaces the wallet's QR for the same amount. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const wallet = await findWallet(ctx);
    const { method, number } = wallet;
    const amount = amountParam(req);
    // No size limit here: the file goes to Cloudinary, which refuses what its plan does not allow.
    const image = await readImage(req, Infinity);
    if (image instanceof NextResponse) return image;

    const { url, publicId } = await uploadImage(image);
    const replaced = await prisma.$transaction(async (tx) => {
      const old = await tx.qrImage.findMany({ where: { method, number, amount }, select: { id: true, publicId: true } });
      await tx.qrImage.deleteMany({ where: { id: { in: old.map((q) => q.id) } } });
      await tx.qrImage.create({ data: { method, number, amount, url, publicId } });
      return old;
    });
    await deleteImages(replaced.map((q) => q.publicId));
    emitAdminUpdate("wallet");
    return NextResponse.json({ ok: true, qrs: await listQrs(wallet) });
  } catch (e) {
    if (e instanceof CloudinaryNotConfiguredError) return NextResponse.json({ error: e.message }, { status: 503 });
    if (e instanceof CloudinaryError) return NextResponse.json({ error: e.message }, { status: 502 });
    return jsonError(e);
  }
}

/** `?qr=<id>` removes that QR; without it every QR of the wallet's number is removed. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const wallet = await findWallet(ctx);
    const { method, number } = wallet;
    const qrId = new URL(req.url).searchParams.get("qr");
    const where = { method, number, ...(qrId ? { id: paymentIdParamSchema.parse(qrId) } : {}) };
    const gone = await prisma.qrImage.findMany({ where, select: { publicId: true } });
    await prisma.qrImage.deleteMany({ where });
    await deleteImages(gone.map((q) => q.publicId));
    emitAdminUpdate("wallet");
    return NextResponse.json({ ok: true, qrs: await listQrs(wallet) });
  } catch (e) {
    return jsonError(e);
  }
}
