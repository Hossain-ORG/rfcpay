import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { imageResponse } from "@/lib/payments/images";
import { paymentIdParamSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: QRs uploaded before Cloudinary, still kept in the database. Newer ones send their Cloudinary URL. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const qr = await prisma.qrImage.findUnique({ where: { id }, select: { mime: true, data: true, url: true } });
    if (qr?.url) return Response.redirect(qr.url, 308);
    return imageResponse(qr?.mime && qr.data ? { mime: qr.mime, data: qr.data } : null);
  } catch (e) {
    return jsonError(e);
  }
}
