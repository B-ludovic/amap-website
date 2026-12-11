-- Saisons et intérêts créés sans contrat par le code d'avant la table, pendant son déploiement.
UPDATE "ExtraContractSeason" AS s SET "contractId" = c."id"
FROM "ExtraContract" AS c WHERE s."contractId" IS NULL AND c."legacyKind" = s."kind";

UPDATE "ExtraContractRequest" AS r SET "contractId" = c."id"
FROM "ExtraContract" AS c WHERE r."contractId" IS NULL AND c."legacyKind" = r."kind";
