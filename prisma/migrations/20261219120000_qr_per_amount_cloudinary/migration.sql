-- DropIndex
DROP INDEX "QrImage_method_number_key";

-- AlterTable
ALTER TABLE "QrImage" ADD COLUMN     "amount" DECIMAL(12,2),
ADD COLUMN     "publicId" TEXT,
ADD COLUMN     "url" TEXT,
ALTER COLUMN "mime" DROP NOT NULL,
ALTER COLUMN "data" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "QrImage_method_number_idx" ON "QrImage"("method", "number");
