-- Épicerie : le 2e règlement porte la date fixée par l'équipe à l'acceptation, et non plus une livraison désignée dans la saison.
ALTER TABLE "ExtraContractSeason" DROP CONSTRAINT "ExtraContractSeason_secondPaymentDateId_fkey";
ALTER TABLE "ExtraContractSeason" DROP COLUMN "secondPaymentDateId";

ALTER TABLE "ExtraContractPayment" ADD COLUMN "dueDate" TIMESTAMP(3),
ALTER COLUMN "dateId" DROP NOT NULL;

-- Le 1er règlement tombe sur une livraison, le 2e sur une date propre : jamais les deux, jamais aucun.
ALTER TABLE "ExtraContractPayment" ADD CONSTRAINT "ExtraContractPayment_dateId_or_dueDate_check" CHECK (("dateId" IS NULL) <> ("dueDate" IS NULL));
