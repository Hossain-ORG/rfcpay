import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { qrUploadUrl } from "@/lib/payments/config";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 1024 * 1024;

/** Decided from the file's own bytes; SVG is refused on purpose because it can carry scripts. */
function imageMime(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

async function findWallet(ctx: { params: Promise<{ id: string }> }) {
  const id = paymentIdParamSchema.parse((await ctx.params).id);
  return prisma.mfsWallet.findUniqueOrThrow({ where: { id } });
}

/** Body: the raw image file. */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { method, number } = await findWallet(ctx);
    const tooLarge = () => NextResponse.json({ error: "Image must be smaller than 1 MB." }, { status: 413 });
    if (Number(req.headers.get("content-length")) > MAX_BYTES) return tooLarge();
    const data = Buffer.from(await req.arrayBuffer());
    if (data.length > MAX_BYTES) return tooLarge();
    const mime = imageMime(data);
    if (!mime) return NextResponse.json({ error: "Upload a PNG, JPG or WebP image." }, { status: 415 });

    const [, qr] = await prisma.$transaction([
      prisma.qrImage.deleteMany({ where: { method, number } }),
      prisma.qrImage.create({ data: { method, number, mime, data }, select: { id: true } }),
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
