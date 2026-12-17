/** Runs once when the server starts: continue webhook deliveries left over from before a restart. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { pumpWebhooks } = await import("@/lib/payments/webhook");
    pumpWebhooks();
  }
}
