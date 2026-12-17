-- AlterTable
ALTER TABLE "Website" ADD COLUMN     "webhookSecret" TEXT;

-- AlterTable
ALTER TABLE "PaymentSettings" ADD COLUMN     "supportEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "supportMessenger" TEXT NOT NULL DEFAULT '';
