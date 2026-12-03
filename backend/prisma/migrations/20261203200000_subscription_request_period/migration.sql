-- AlterTable : colonnes remplies avant de devenir obligatoires. Une demande déjà
-- envoyée garde ce que l'ancienne règle lui aurait donné : une période glissante
-- depuis son envoi, à la formule pleine.
ALTER TABLE "SubscriptionRequest"
  ADD COLUMN "contractStart" TIMESTAMP(3),
  ADD COLUMN "contractEnd" TIMESTAMP(3),
  ADD COLUMN "deliveredWeeks" INTEGER;

UPDATE "SubscriptionRequest" SET
  "contractStart" = "createdAt",
  "contractEnd" = "createdAt" + CASE "type" WHEN 'ANNUAL' THEN INTERVAL '1 year' ELSE INTERVAL '3 months' END,
  "deliveredWeeks" = CASE "type" WHEN 'ANNUAL' THEN 49 ELSE 12 END;

ALTER TABLE "SubscriptionRequest"
  ALTER COLUMN "contractStart" SET NOT NULL,
  ALTER COLUMN "contractEnd" SET NOT NULL,
  ALTER COLUMN "deliveredWeeks" SET NOT NULL;
