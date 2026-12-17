import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { imageResponse } from "@/lib/payments/images";
import { paymentIdParamSchema } from "@/lib/payments/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: the checkout page shows this image. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    return imageResponse(await prisma.brandLogo.findUnique({ where: { id } }));
  } catch (e) {
    return jsonError(e);
  }
}
