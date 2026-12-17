import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { serializeWallet } from "@/lib/payments/serialize";
import { createWalletSchema } from "@/lib/payments/validation";
import { emitAdminUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const wallets = await prisma.mfsWallet.findMany({
      orderBy: [{ createdAt: "desc" }],
      include: { website: { select: { id: true, name: true } } },
    });
    return NextResponse.json({ wallets: wallets.map((w) => serializeWallet(w)) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

export async function POST(req: Request) {
  try {
    const input = createWalletSchema.parse(await readJson(req));

    if (input.websiteId) {
      const site = await prisma.website.findUnique({ where: { id: input.websiteId } });
      if (!site) {
        return NextResponse.json({ error: "Selected website does not exist." }, { status: 404 });
      }
    }

    // The unique index can't catch this one for shared wallets: Postgres treats NULL websiteIds as distinct.
    const duplicate = await prisma.mfsWallet.findFirst({
      where: { websiteId: input.websiteId, method: input.method, number: input.number },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: "This provider number is already added.", fieldErrors: { number: "Number already exists for this provider." } },
        { status: 409 },
      );
    }

    try {
      const wallet = await prisma.mfsWallet.create({
        data: {
          websiteId: input.websiteId,
          method: input.method,
          number: input.number,
          label: input.label,
          isActive: input.isActive,
        },
        include: { website: { select: { id: true, name: true } } },
      });
      emitAdminUpdate("wallet");
      return NextResponse.json({ ok: true, wallet: serializeWallet(wallet) }, { status: 201 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return NextResponse.json(
          { error: "This provider number is already added for that website.", fieldErrors: { number: "Number already exists for this provider & website." } },
          { status: 409 },
        );
      }
      throw e;
    }
  } catch (e) {
    return jsonError(e);
  }
}
