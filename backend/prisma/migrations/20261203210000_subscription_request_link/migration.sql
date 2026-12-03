-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN "requestId" TEXT;

-- Contrats existants : la dernière demande approuvée du même adhérent (par son
-- compte, ou par son email pour une demande sans compte), même formule, envoyée
-- avant le contrat ; une demande ne sert qu'au premier contrat.
WITH candidats AS (
  SELECT s."id" AS "subscriptionId", s."createdAt", (
    SELECT r."id" FROM "SubscriptionRequest" r
    JOIN "User" u ON u."id" = s."userId"
    WHERE (r."userId" = s."userId" OR (r."userId" IS NULL AND r."email" = u."email"))
      AND r."type" = s."type"
      AND r."basketSize" = s."basketSize"
      AND r."status" = 'APPROVED'
      AND r."createdAt" <= s."createdAt"
    ORDER BY r."createdAt" DESC
    LIMIT 1
  ) AS "requestId"
  FROM "Subscription" s
), paires AS (
  SELECT DISTINCT ON ("requestId") "subscriptionId", "requestId"
  FROM candidats
  WHERE "requestId" IS NOT NULL
  ORDER BY "requestId", "createdAt"
)
UPDATE "Subscription" s SET "requestId" = p."requestId"
FROM paires p
WHERE s."id" = p."subscriptionId";

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_requestId_key" ON "Subscription"("requestId");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SubscriptionRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
