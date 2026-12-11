-- Dernières lignes sans contrat rattachées par leur ancienne sorte, comme en 20261211140000.
UPDATE "ExtraContractSeason" AS s SET "contractId" = c."id"
FROM "ExtraContract" AS c WHERE s."contractId" IS NULL AND c."legacyKind" = s."kind";

UPDATE "ExtraContractRequest" AS r SET "contractId" = c."id"
FROM "ExtraContract" AS c WHERE r."contractId" IS NULL AND c."legacyKind" = r."kind";

-- Une ligne impossible à rattacher arrête tout, avant de toucher aux colonnes.
DO $$
DECLARE
  saisons  INTEGER := (SELECT count(*) FROM "ExtraContractSeason" WHERE "contractId" IS NULL);
  interets INTEGER := (SELECT count(*) FROM "ExtraContractRequest" WHERE "contractId" IS NULL);
BEGIN
  IF saisons + interets > 0 THEN
    RAISE EXCEPTION 'Rattachement impossible : % saison(s) et % intérêt(s) sans contrat ni ancienne sorte', saisons, interets;
  END IF;
END $$;

DROP INDEX "ExtraContract_legacyKind_key";
ALTER TABLE "ExtraContract" DROP COLUMN "legacyKind";

ALTER TABLE "ExtraContractRequest" DROP COLUMN "kind",
ALTER COLUMN "contractId" SET NOT NULL;

ALTER TABLE "ExtraContractSeason" DROP COLUMN "kind",
ALTER COLUMN "contractId" SET NOT NULL;

DROP TYPE "ExtraContractKind";
