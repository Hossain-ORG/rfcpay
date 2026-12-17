import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { normalizeReceiverNumber, type MfsMethod } from "@/lib/payments/parser";
import { serializeWallet } from "@/lib/payments/serialize";
import { paymentIdParamSchema, updateWalletSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = paymentIdParamSchema.parse((await ctx.params).id);
    const input = updateWalletSchema.parse(await readJson(req));

    const existing = await prisma.mfsWallet.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Wallet not found." }, { status: 404 });

    let target: { method: MfsMethod; number: string } | undefined;
    if (input.method !== undefined || input.number !== undefined) {
      const method = input.method ?? existing.method;
      const number = normalizeReceiverNumber(input.number ?? existing.number, method);
      if (!number) {
        return NextResponse.json(
          { error: "Enter a valid number", fieldErrors: { number: "Enter a valid number" } },
          { status: 400 },
        );
      }
      const duplicate = await prisma.mfsWallet.findFirst({
        where: { id: { not: id }, websiteId: existing.websiteId, method, number },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: "This provider number already exists.", fieldErrors: { number: "Number already exists." } },
          { status: 409 },
        );
      }
      target = { method, number };
    }

    try {
      const wallet = await prisma.mfsWallet.update({
        where: { id },
        data: {
          ...target,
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
