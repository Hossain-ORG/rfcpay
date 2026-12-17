import { onAdminUpdate } from "@/lib/realtime/bus";
import { sseResponse } from "@/lib/realtime/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return sseResponse(req, (send) => {
    const unsubscribe = onAdminUpdate((payload) => send("update", payload));
    send("connected", { ok: true, at: Date.now() });
    return unsubscribe;
  });
}
