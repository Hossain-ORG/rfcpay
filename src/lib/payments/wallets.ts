import { prisma } from "@/lib/db";
import type { MfsMethod } from "./parser";
import { getPaymentSettings, receiverNumberFor } from "./settings";

/**
 * Resolves the active receiver MFS number for a payment:
 *  1. Active wallet assigned to the specific website + method
 *  2. Active global wallet (websiteId = null) + method
 *  3. Fallback to PaymentSettings (DB / .env)
 */
export async function resolveReceiverNumber(
  method: MfsMethod,
  websiteId?: string | null,
): Promise<string> {
  if (websiteId) {
    const siteWallet = await prisma.mfsWallet.findFirst({
      where: { websiteId, method, isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (siteWallet) return siteWallet.number;
  }

  const globalWallet = await prisma.mfsWallet.findFirst({
    where: { websiteId: null, method, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  if (globalWallet) return globalWallet.number;

  const settings = await getPaymentSettings();
  return receiverNumberFor(settings, method);
}
