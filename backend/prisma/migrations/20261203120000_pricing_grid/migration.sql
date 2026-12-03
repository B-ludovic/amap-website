-- CreateTable
CREATE TABLE "PricingGrid" (
    "id" TEXT NOT NULL,
    "smallWeeklyPrice" DOUBLE PRECISION NOT NULL,
    "largeWeeklyPrice" DOUBLE PRECISION NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingGrid_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PricingGrid_effectiveFrom_key" ON "PricingGrid"("effectiveFrom");

-- Grille d'origine : les prix de WEEKLY_PRICE, datée avant tout contrat pour
-- couvrir n'importe quelle date de début.
INSERT INTO "PricingGrid" ("id", "smallWeeklyPrice", "largeWeeklyPrice", "effectiveFrom")
VALUES (gen_random_uuid()::text, 19, 29.80, '2000-01-01 00:00:00');

-- AlterTable : colonne remplie avant de devenir obligatoire.
ALTER TABLE "Subscription" ADD COLUMN "pricingGridId" TEXT;
UPDATE "Subscription" SET "pricingGridId" = (SELECT "id" FROM "PricingGrid");
ALTER TABLE "Subscription" ALTER COLUMN "pricingGridId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "Subscription_pricingGridId_idx" ON "Subscription"("pricingGridId");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_pricingGridId_fkey" FOREIGN KEY ("pricingGridId") REFERENCES "PricingGrid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
