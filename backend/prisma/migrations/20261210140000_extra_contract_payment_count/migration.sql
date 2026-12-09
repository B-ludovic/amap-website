-- Épicerie : chèque ou virement, en 1 ou 2 fois ; le 2e règlement tombe à une livraison désignée dans la saison.
ALTER TABLE "ExtraContractOrder" RENAME COLUMN "chequeCount" TO "paymentCount";

ALTER TABLE "ExtraContractSeason" RENAME COLUMN "maxChequeCount" TO "maxPaymentCount";
UPDATE "ExtraContractSeason" SET "maxPaymentCount" = 2 WHERE "maxPaymentCount" > 2;

ALTER TABLE "ExtraContractSeason" ADD COLUMN "secondPaymentDateId" TEXT;
ALTER TABLE "ExtraContractSeason" ADD CONSTRAINT "ExtraContractSeason_secondPaymentDateId_fkey" FOREIGN KEY ("secondPaymentDateId") REFERENCES "ExtraContractDate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
