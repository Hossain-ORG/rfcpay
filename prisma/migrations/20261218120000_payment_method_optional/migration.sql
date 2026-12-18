-- Method and sender number can be chosen on the checkout page instead of at creation.
ALTER TABLE "Payment" ALTER COLUMN "method" DROP NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "senderNumber" DROP NOT NULL;
