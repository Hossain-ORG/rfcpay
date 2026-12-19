import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { checkoutBrand } from "@/lib/payments/brand";
import { qrImageFor } from "@/lib/payments/config";
import { expireIfDue } from "@/lib/payments/matcher";
import { MFS_METHODS } from "@/lib/payments/parser";
import { serializePayment } from "@/lib/payments/serialize";
import { resolveReceiverNumber } from "@/lib/payments/wallets";
import CheckoutClient, { type PayChannels } from "./CheckoutClient";

export const dynamic = "force-dynamic";

/** The browser tab shows the merchant's logo (the same one the checkout page shows). */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!id || id.length > 64) return {};
  const payment = await prisma.payment.findUnique({
    where: { id },
    select: { website: { select: { name: true, logoUrl: true, supportContacts: true } } },
  });
  if (!payment) return {};
  const { logoUrl } = await checkoutBrand(payment.website);
  return { icons: { icon: logoUrl, shortcut: logoUrl, apple: logoUrl } };
}

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ theme?: string | string[]; lang?: string | string[] }>;
}) {
  const { id } = await params;
  const { theme, lang } = await searchParams;
  if (!id || id.length > 64) notFound();

  await expireIfDue(id);
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { website: { select: { id: true, name: true, domain: true, logoUrl: true, supportContacts: true } } },
  });
  if (!payment) notFound();

  const channels = Object.fromEntries(
    await Promise.all(
      MFS_METHODS.map(async (method) => {
        const locked = method === payment.method ? payment.receiverNumber : null;
        const receiver = locked || (await resolveReceiverNumber(method, payment.websiteId));
        return [method, { receiver, qr: receiver ? await qrImageFor(method, receiver, payment.amount) : null }] as const;
      }),
    ),
  ) as PayChannels;

  return (
    <CheckoutClient
      initial={serializePayment(payment)}
      channels={channels}
      brand={await checkoutBrand(payment.website)}
      dark={theme === "dark"}
      initialLang={lang === "en" ? "en" : "bn"}
    />
  );
}
