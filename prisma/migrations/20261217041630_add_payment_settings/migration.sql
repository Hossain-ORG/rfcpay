-- CreateTable
CREATE TABLE "PaymentSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "bkashNumber" TEXT NOT NULL DEFAULT '',
    "nagadNumber" TEXT NOT NULL DEFAULT '',
    "rocketNumber" TEXT NOT NULL DEFAULT '',
    "paymentTtlMinutes" INTEGER NOT NULL DEFAULT 15,
    "matchWindowMinutes" INTEGER NOT NULL DEFAULT 30,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("id")
);
