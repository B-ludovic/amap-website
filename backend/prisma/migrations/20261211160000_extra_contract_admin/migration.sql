-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'CREATE_EXTRA_CONTRACT';
ALTER TYPE "AuditAction" ADD VALUE 'UPDATE_EXTRA_CONTRACT';
ALTER TYPE "AuditAction" ADD VALUE 'DELETE_EXTRA_CONTRACT';

-- AlterTable
ALTER TABLE "ExtraContract" ADD COLUMN "isVisible" BOOLEAN NOT NULL DEFAULT false;

-- Les deux contrats d'avant la table étaient déjà montrés aux adhérents.
UPDATE "ExtraContract" SET "isVisible" = true WHERE "legacyKind" IS NOT NULL;

-- Un contrat sans ferme prend celle de sa dernière saison.
UPDATE "ExtraContract" AS c SET "producerId" = (
  SELECT s."producerId" FROM "ExtraContractSeason" AS s
  WHERE s."contractId" = c."id" ORDER BY s."createdAt" DESC LIMIT 1
)
WHERE c."producerId" IS NULL;

-- AlterTable : un contrat créé par l'équipe n'a pas d'ancienne sorte.
ALTER TABLE "ExtraContractSeason" ALTER COLUMN "kind" DROP NOT NULL;
ALTER TABLE "ExtraContractRequest" ALTER COLUMN "kind" DROP NOT NULL;
