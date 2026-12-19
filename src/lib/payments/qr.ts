import type { Prisma } from "@prisma/client";
import { qrPublicUrl } from "./config";
import type { WalletQrDTO } from "./serialize";

type QrRow = { id: string; method: string; number: string; amount: Prisma.Decimal | null; url: string | null };

/** QRs of one wallet: amount-specific ones from smallest to largest, then the one for any amount. */
export function walletQrs(rows: QrRow[], wallet: { method: string; number: string }): WalletQrDTO[] {
  return rows
    .filter((q) => q.method === wallet.method && q.number === wallet.number)
    .sort((a, b) => (a.amount === null ? 1 : b.amount === null ? -1 : a.amount.comparedTo(b.amount)))
    .map((q) => ({ id: q.id, amount: q.amount?.toFixed(2) ?? null, url: qrPublicUrl(q) }));
}
