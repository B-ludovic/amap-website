-- Épicerie : le moyen choisi dans la commande, et un règlement par livraison commandée.
-- AlterTable
ALTER TABLE "ExtraContractOrder" ADD COLUMN     "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CHEQUE';

-- CreateTable
CREATE TABLE "ExtraContractPayment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "dateId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'EXPECTED',
    "checkNumber" TEXT,
    "receivedAt" TIMESTAMP(3),
    "remittedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContractPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExtraContractPayment_dateId_idx" ON "ExtraContractPayment"("dateId");

-- CreateIndex
CREATE INDEX "ExtraContractPayment_status_idx" ON "ExtraContractPayment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractPayment_orderId_dateId_key" ON "ExtraContractPayment"("orderId", "dateId");

-- AddForeignKey
ALTER TABLE "ExtraContractPayment" ADD CONSTRAINT "ExtraContractPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ExtraContractOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractPayment" ADD CONSTRAINT "ExtraContractPayment_dateId_fkey" FOREIGN KEY ("dateId") REFERENCES "ExtraContractDate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

