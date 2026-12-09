-- Un chèque déposé ou encaissé devient « remis à la ferme », daté de sa sortie de la pochette.
UPDATE "Payment" SET "depositedAt" = COALESCE("depositedAt", "paidAt") WHERE "status" IN ('DEPOSITED', 'SUCCEEDED');

-- AlterEnum
BEGIN;
CREATE TYPE "PaymentStatus_new" AS ENUM ('RECEIVED', 'REMITTED', 'FAILED', 'RETURNED');
ALTER TABLE "Payment" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Payment" ALTER COLUMN "status" TYPE "PaymentStatus_new" USING (
  CASE WHEN "status" IN ('DEPOSITED', 'SUCCEEDED') THEN 'REMITTED' ELSE "status"::text END
)::"PaymentStatus_new";
ALTER TYPE "PaymentStatus" RENAME TO "PaymentStatus_old";
ALTER TYPE "PaymentStatus_new" RENAME TO "PaymentStatus";
DROP TYPE "PaymentStatus_old";
ALTER TABLE "Payment" ALTER COLUMN "status" SET DEFAULT 'RECEIVED';
COMMIT;

-- AlterTable
ALTER TABLE "Payment" RENAME COLUMN "depositedAt" TO "remittedAt";
ALTER TABLE "Payment" DROP COLUMN "paidAt";
