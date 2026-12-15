-- AlterTable
ALTER TABLE "AmapClosure" ADD COLUMN "announcedAt" TIMESTAMP(3);

-- Fermetures déjà annoncées, d'après le journal d'audit.
UPDATE "AmapClosure" AS c
SET "announcedAt" = a."premiere"
FROM (
  SELECT "targetId", MIN("createdAt") AS "premiere"
  FROM "AuditLog"
  WHERE "action" IN ('CREATE_CLOSURE', 'UPDATE_CLOSURE')
    AND "details"->>'announcementLaunched' = 'true'
  GROUP BY "targetId"
) AS a
WHERE a."targetId" = c."id";
