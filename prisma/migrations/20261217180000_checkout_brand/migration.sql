-- Name, logo and support contacts shown on the checkout page. Only adds columns and a table.
ALTER TABLE "PaymentSettings"
  ADD COLUMN "brandName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "supportPhone" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "supportWhatsapp" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "supportTelegram" TEXT NOT NULL DEFAULT '';

CREATE TABLE "BrandLogo" (
    "id" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrandLogo_pkey" PRIMARY KEY ("id")
);
