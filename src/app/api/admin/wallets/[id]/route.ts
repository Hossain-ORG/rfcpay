import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { normalizeReceiverNumber } from "@/lib/payments/parser";
import { serializeWallet } from "@/lib/payments/serialize";
import { paymentIdParamSchema, updateWalletSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const input = updateWalletSchema.parse(await readJson(req));

    let nextNumber = input.number;
    if (nextNumber !== undefined && input.method === undefined) {
      const existing = await prisma.mfsWallet.findUnique({ where: { id } });
      if (!existing) return NextResponse.json({ error: "Wallet not found." }, { status: 404 });
      const normalized = normalizeReceiverNumber(nextNumber, existing.method);
      if (!normalized) {
        return NextResponse.json(
          { error: "Enter a valid number", fieldErrors: { number: "Enter a valid number" } },
          { status: 400 },
        );
      }
      nextNumber = normalized;
    }

    try {
      const wallet = await prisma.mfsWallet.update({
        where: { id },
        data: {
          ...(input.method !== undefined ? { method: input.method } : {}),
          ...(nextNumber !== undefined ? { number: nextNumber } : {}),
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: { website: { select: { id: true, name: true } } },
      });

      emitAdminUpdate("wallet");
      return NextResponse.json({ ok: true, wallet: serializeWallet(wallet) });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return NextResponse.json(
          { error: "This provider number already exists.", fieldErrors: { number: "Number already exists." } },
          { status: 409 },
        );
      }
      throw e;
    }
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    await prisma.mfsWallet.delete({ where: { id } });
    emitAdminUpdate("wallet");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
