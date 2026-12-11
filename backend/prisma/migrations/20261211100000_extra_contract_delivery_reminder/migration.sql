-- Épicerie : l'avis 30 jours avant chaque livraison commandée, et celui du 2e règlement.
ALTER TYPE "EmailKind" ADD VALUE 'EXTRA_CONTRACT_DELIVERY_NOTICE';
ALTER TYPE "EmailKind" ADD VALUE 'EXTRA_CONTRACT_PAYMENT_NOTICE';

-- CreateTable
CREATE TABLE "ExtraContractDeliveryReminder" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "dateId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtraContractDeliveryReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExtraContractDeliveryReminder_dateId_idx" ON "ExtraContractDeliveryReminder"("dateId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractDeliveryReminder_orderId_dateId_key" ON "ExtraContractDeliveryReminder"("orderId", "dateId");

-- AddForeignKey
ALTER TABLE "ExtraContractDeliveryReminder" ADD CONSTRAINT "ExtraContractDeliveryReminder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ExtraContractOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractDeliveryReminder" ADD CONSTRAINT "ExtraContractDeliveryReminder_dateId_fkey" FOREIGN KEY ("dateId") REFERENCES "ExtraContractDate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
