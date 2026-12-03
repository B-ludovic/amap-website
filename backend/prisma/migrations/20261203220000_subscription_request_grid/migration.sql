-- AlterTable : colonne remplie avant de devenir obligatoire.
ALTER TABLE "SubscriptionRequest" ADD COLUMN "pricingGridId" TEXT;

-- Demandes existantes : la grille du contrat qu'elles ont créé, sinon celle en
-- vigueur au premier jour de leur période, celle que la liste affichait déjà.
UPDATE "SubscriptionRequest" r SET "pricingGridId" = COALESCE(
  (SELECT s."pricingGridId" FROM "Subscription" s WHERE s."requestId" = r."id"),
  (SELECT g."id" FROM "PricingGrid" g WHERE g."effectiveFrom" <= r."contractStart" ORDER BY g."effectiveFrom" DESC LIMIT 1)
);

ALTER TABLE "SubscriptionRequest" ALTER COLUMN "pricingGridId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "SubscriptionRequest_pricingGridId_idx" ON "SubscriptionRequest"("pricingGridId");

-- AddForeignKey
ALTER TABLE "SubscriptionRequest" ADD CONSTRAINT "SubscriptionRequest_pricingGridId_fkey" FOREIGN KEY ("pricingGridId") REFERENCES "PricingGrid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
