import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { pruneOldNotifications } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await pruneOldNotifications();

    const [rows, unreadCount] = await Promise.all([
      prisma.adminNotification.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.adminNotification.count({
        where: { seen: false },
      }),
    ]);

    return NextResponse.json(
      {
        notifications: rows.map((r) => ({
          id: r.id,
          type: r.type,
          titleEn: r.titleEn,
          titleBn: r.titleBn,
          bodyEn: r.bodyEn,
          bodyBn: r.bodyBn,
          href: r.href,
          seen: r.seen,
          at: r.createdAt.getTime(),
        })),
        unreadCount,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}

export async function PATCH() {
  try {
    await prisma.adminNotification.updateMany({
      where: { seen: false },
      data: { seen: true },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

export async function DELETE() {
  try {
    await prisma.adminNotification.deleteMany({});
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
