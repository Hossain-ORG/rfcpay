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

    if (!receiverNumber) {
      return NextResponse.json(
        { error: "এই পদ্ধতিতে এখন পেমেন্ট নেওয়া যাচ্ছে না। অন্য পদ্ধতি বেছে নিন।", code: "METHOD_UNAVAILABLE" },
        { status: 409 },
      );
    }

    // Conditional: the SMS may have paid this session a moment ago.
    const changed = await prisma.payment.updateMany({
      where: { id: paymentId, status: "PENDING" },
      data: {
        method: input.method,
        senderNumber: input.senderNumber,
        receiverNumber,
      },
    });
    if (changed.count !== 1) {
      return NextResponse.json({ error: "Payment session is no longer pending." }, { status: 409 });
    }
    const updated = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { website: { select: { id: true, name: true, domain: true, logoUrl: true, supportNumber: true } } },
    });

    if (existing.method !== updated.method || existing.senderNumber !== updated.senderNumber) {
      emitAdminUpdate("payment", updated.id);
    }

    return NextResponse.json({
      ok: true,
      payment: serializePayment(updated),
      receiverNumber,
    });
  } catch (e) {
    return jsonError(e);
  }
}
