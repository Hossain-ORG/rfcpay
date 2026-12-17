import { prisma } from "@/lib/db";
import { onPaymentUpdate } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          /* stream closed */
        }
      };

      // Send initial snapshot once on connect
      try {
        const payment = await prisma.payment.findUnique({ where: { id } });
        if (payment) {
          let current = payment;
          if (current.status === "PENDING" && current.expiresAt <= new Date()) {
            current = await prisma.payment.update({
              where: { id: current.id },
              data: { status: "EXPIRED" },
            });
          }
          send("status", {
            status: current.status.toLowerCase() as "pending" | "paid" | "expired",
            trxId: current.trxId ?? null,
            paidAt: current.paidAt?.toISOString() ?? null,
            serverTime: new Date().toISOString(),
          });
        }
      } catch {
        /* ignore transient DB read */
      }

      const unsub = onPaymentUpdate(id, (payload) => {
        send("status", payload);
      });

      const keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive ${Date.now()}\n\n`));
        } catch {
          /* stream closed */
        }
      }, 25_000);

      cleanup = () => {
        clearInterval(keepalive);
        unsub();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      req.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
