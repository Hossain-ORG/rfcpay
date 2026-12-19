import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { pruneOldNotifications } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE_MAX = 500;

/**
 * `?filter=unread|read` (default all), `?page=1`, `?pageSize=50`; or `?offset=20` in place of page (the bell loads more as it scrolls).
 * Answers the page plus how many there are in all, read, unread and today (`unreadCount` kept for the bell).
 */
export async function GET(req: Request) {
  try {
    await pruneOldNotifications();

    const q = new URL(req.url).searchParams;
    const filter = q.get("filter");
    const seen = filter === "unread" ? false : filter === "read" ? true : undefined;
    const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number(q.get("pageSize")) || 50));
    const page = Math.max(1, Math.floor(Number(q.get("page")) || 1));
    const offset = q.has("offset") ? Math.max(0, Math.floor(Number(q.get("offset")) || 0)) : (page - 1) * pageSize;
    const where = seen === undefined ? {} : { seen };

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [rows, total, all, unreadCount, today] = await Promise.all([
      prisma.adminNotification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: pageSize,
      }),
      prisma.adminNotification.count({ where }),
      prisma.adminNotification.count(),
      prisma.adminNotification.count({ where: { seen: false } }),
      prisma.adminNotification.count({ where: { createdAt: { gte: startOfToday } } }),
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
        total,
        counts: { all, unread: unreadCount, read: all - unreadCount, today },
        unreadCount,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}

/** Body `{ id }` marks one notification read; an empty body marks all. Nothing is deleted here: rows older than 90 days are pruned. */
export async function PATCH(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { id?: unknown };
    const id = typeof body?.id === "string" && body.id ? body.id : undefined;
    await prisma.adminNotification.updateMany({
      where: { seen: false, ...(id ? { id } : {}) },
      data: { seen: true },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
