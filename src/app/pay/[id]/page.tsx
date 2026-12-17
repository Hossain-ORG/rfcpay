import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { qrImageExists, qrImagePath } from "@/lib/payments/config";
import { expireIfDue } from "@/lib/payments/matcher";
import { serializePayment } from "@/lib/payments/serialize";
import { resolveReceiverNumber } from "@/lib/payments/wallets";
import CheckoutClient from "./CheckoutClient";

export const dynamic = "force-dynamic";

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id || id.length > 64) notFound();

  await expireIfDue(id);
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { website: { select: { id: true, name: true, domain: true, logoUrl: true, supportNumber: true } } },
  });
  if (!payment) notFound();

  const receiverNumber =
    payment.receiverNumber || (await resolveReceiverNumber(payment.method, payment.websiteId));

  return (
    <CheckoutClient
      initial={serializePayment(payment)}
      receiverNumber={receiverNumber}
      qrImage={qrImageExists(payment.method) ? qrImagePath(payment.method) : null}
    />
  );
}
