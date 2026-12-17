-- CreateTable
CREATE TABLE "Website" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "logoUrl" TEXT,
    "supportNumber" VARCHAR(20),
    "apiKey" TEXT NOT NULL,
    "webhookUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Website_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfsWallet" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT,
    "method" "PaymentMethod" NOT NULL,
    "number" VARCHAR(15) NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Personal',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MfsWallet_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "websiteId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "receiverNumber" VARCHAR(15);

-- CreateIndex
CREATE UNIQUE INDEX "Website_apiKey_key" ON "Website"("apiKey");
CREATE INDEX "Website_isActive_idx" ON "Website"("isActive");

CREATE UNIQUE INDEX "MfsWallet_websiteId_method_number_key" ON "MfsWallet"("websiteId", "method", "number");
CREATE INDEX "MfsWallet_method_isActive_idx" ON "MfsWallet"("method", "isActive");
CREATE INDEX "MfsWallet_websiteId_method_isActive_idx" ON "MfsWallet"("websiteId", "method", "isActive");

CREATE INDEX "Payment_websiteId_idx" ON "Payment"("websiteId");

-- AddForeignKey
ALTER TABLE "MfsWallet" ADD CONSTRAINT "MfsWallet_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE SET NULL ON UPDATE CASCADE;
