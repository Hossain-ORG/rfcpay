import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { expireIfDue } from "@/lib/payments/matcher";
import { MFS_METHODS, isValidBdNumber, normalizeBdNumber } from "@/lib/payments/parser";
import { serializePayment } from "@/lib/payments/serialize";
import { paymentIdParamSchema } from "@/lib/payments/validation";
import { resolveReceiverNumber } from "@/lib/payments/wallets";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSessionSchema = z.object({
  method: z.enum(MFS_METHODS),
  senderNumber: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const n = normalizeBdNumber(v);
      if (!n || !isValidBdNumber(n)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।",
        });
        return z.NEVER;
      }
      return n;
    }),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const paymentId = paymentIdParamSchema.parse((await ctx.params).id);
    const input = updateSessionSchema.parse(await readJson(req));

    await expireIfDue(paymentId);
    const existing = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!existing) {
      return NextResponse.json({ error: "Payment session not found." }, { status: 404 });
    }
    if (existing.status !== "PENDING" || existing.expiresAt <= new Date()) {
      return NextResponse.json({ error: "Payment session is no longer pending." }, { status: 409 });
    }

    const receiverNumber = await resolveReceiverNumber(input.method, existing.websiteId);

    const updated = await prisma.payment.update({
      where: { id: paymentId },
      data: {
        method: input.method,
        senderNumber: input.senderNumber,
        receiverNumber: receiverNumber || null,
      },
      include: { website: { select: { id: true, name: true, domain: true, logoUrl: true, supportNumber: true } } },
    });

    emitAdminUpdate("payment", updated.id);

    return NextResponse.json({
      ok: true,
      payment: serializePayment(updated),
      receiverNumber,
    });
  } catch (e) {
    return jsonError(e);
  }
}
