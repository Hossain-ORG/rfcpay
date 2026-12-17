import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { paymentIdParamSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: the checkout page shows this image. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const qr = await prisma.qrImage.findUnique({ where: { id } });
    if (!qr) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new Response(new Uint8Array(qr.data), {
      headers: {
        "content-type": qr.mime,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
