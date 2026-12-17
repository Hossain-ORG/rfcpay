import type { Website } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ImageFile } from "./images";
import { getPaymentSettings } from "./settings";
import { readSupportContacts, type BrandInput, type SupportContact } from "./validation";

const SETTINGS_ID = "default";
const DEFAULT_NAME = "RFC Pay";
const DEFAULT_LOGO = "/mini-logo.png";

export interface BrandSettings extends BrandInput {
  /** Uploaded logo, or null while the built-in one is used. */
  logoUrl: string | null;
}

/** What the customer sees on the checkout page. */
export interface CheckoutBrand {
  name: string;
  logoUrl: string;
  contacts: SupportContact[];
}

export async function getBrandSettings(): Promise<BrandSettings> {
  const [row, logo] = await Promise.all([
    prisma.paymentSettings.findUnique({
      where: { id: SETTINGS_ID },
      select: {
        brandName: true,
        supportPhone: true,
        supportWhatsapp: true,
        supportTelegram: true,
        supportEmail: true,
        supportMessenger: true,
      },
    }),
    prisma.brandLogo.findFirst({ orderBy: { createdAt: "desc" }, select: { id: true } }),
  ]);
  return {
    brandName: row?.brandName || DEFAULT_NAME,
    supportPhone: row?.supportPhone ?? "",
    supportWhatsapp: row?.supportWhatsapp ?? "",
    supportTelegram: row?.supportTelegram ?? "",
    supportEmail: row?.supportEmail ?? "",
    supportMessenger: row?.supportMessenger ?? "",
    logoUrl: logo ? `/api/logo/${logo.id}` : null,
  };
}

export async function saveBrandSettings(input: BrandInput): Promise<BrandSettings> {
  // Creating the row switches the other settings from .env to the database, so copy them along.
  const { bkashNumber, nagadNumber, rocketNumber, paymentTtlMinutes, matchWindowMinutes } = await getPaymentSettings();
  await prisma.paymentSettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, bkashNumber, nagadNumber, rocketNumber, paymentTtlMinutes, matchWindowMinutes, ...input },
    update: input,
  });
  return getBrandSettings();
}

export async function saveBrandLogo(image: ImageFile | null): Promise<void> {
  await prisma.$transaction([
    prisma.brandLogo.deleteMany(),
    ...(image ? [prisma.brandLogo.create({ data: image, select: { id: true } })] : []),
  ]);
}

/** The website's own name, logo and contacts win over the general ones from Settings. If it has any contact, only those show. */
export async function checkoutBrand(
  website: Pick<Website, "name" | "logoUrl" | "supportContacts"> | null,
): Promise<CheckoutBrand> {
  const brand = await getBrandSettings();
  const own = readSupportContacts(website?.supportContacts);
  const general: SupportContact[] = [
    { type: "phone", value: brand.supportPhone },
    { type: "whatsapp", value: brand.supportWhatsapp },
    { type: "telegram", value: brand.supportTelegram },
    { type: "email", value: brand.supportEmail },
    { type: "messenger", value: brand.supportMessenger },
  ];
  return {
    name: website?.name || brand.brandName,
    logoUrl: website?.logoUrl || brand.logoUrl || DEFAULT_LOGO,
    contacts: own.length > 0 ? own : general.filter((c) => c.value),
  };
}
