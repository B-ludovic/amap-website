-- AlterTable : colonne remplie avant de devenir obligatoire, au nombre de
-- semaines de la formule pleine (DELIVERED_WEEKS).
ALTER TABLE "Subscription" ADD COLUMN "deliveredWeeks" INTEGER;
UPDATE "Subscription" SET "deliveredWeeks" = CASE "type" WHEN 'ANNUAL' THEN 49 ELSE 12 END;
ALTER TABLE "Subscription" ALTER COLUMN "deliveredWeeks" SET NOT NULL;
