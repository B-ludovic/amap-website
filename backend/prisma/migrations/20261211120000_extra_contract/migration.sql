-- CreateTable
CREATE TABLE "ExtraContract" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "productLabel" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "numberPrefix" TEXT NOT NULL,
    "producerId" TEXT,
    "legacyKind" "ExtraContractKind",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContract_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContract_slug_key" ON "ExtraContract"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContract_numberPrefix_key" ON "ExtraContract"("numberPrefix");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContract_legacyKind_key" ON "ExtraContract"("legacyKind");

-- CreateIndex
CREATE INDEX "ExtraContract_producerId_idx" ON "ExtraContract"("producerId");

-- AddForeignKey
ALTER TABLE "ExtraContract" ADD CONSTRAINT "ExtraContract_producerId_fkey" FOREIGN KEY ("producerId") REFERENCES "Producer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Les deux contrats de config/extraContracts.js, avec la ferme de leur dernière saison.
INSERT INTO "ExtraContract" ("id", "label", "productLabel", "slug", "numberPrefix", "legacyKind", "producerId", "updatedAt")
VALUES
  (gen_random_uuid()::text, 'Contrat œufs', 'œufs', 'oeufs', 'OEU', 'EGGS',
   (SELECT "producerId" FROM "ExtraContractSeason" WHERE "kind" = 'EGGS' ORDER BY "createdAt" DESC LIMIT 1),
   CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Contrat épicerie', 'produits d''épicerie', 'epicerie', 'EPI', 'GROCERY',
   (SELECT "producerId" FROM "ExtraContractSeason" WHERE "kind" = 'GROCERY' ORDER BY "createdAt" DESC LIMIT 1),
   CURRENT_TIMESTAMP);

-- AlterTable
ALTER TABLE "ExtraContractSeason" ADD COLUMN "contractId" TEXT;

UPDATE "ExtraContractSeason" AS s SET "contractId" = c."id"
FROM "ExtraContract" AS c WHERE c."legacyKind" = s."kind";

-- CreateIndex
CREATE INDEX "ExtraContractSeason_contractId_status_idx" ON "ExtraContractSeason"("contractId", "status");

-- AddForeignKey
ALTER TABLE "ExtraContractSeason" ADD CONSTRAINT "ExtraContractSeason_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ExtraContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "ExtraContractRequest" ADD COLUMN "contractId" TEXT;

UPDATE "ExtraContractRequest" AS r SET "contractId" = c."id"
FROM "ExtraContract" AS c WHERE c."legacyKind" = r."kind";

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractRequest_userId_contractId_key" ON "ExtraContractRequest"("userId", "contractId");

-- CreateIndex
CREATE INDEX "ExtraContractRequest_contractId_status_idx" ON "ExtraContractRequest"("contractId", "status");

-- AddForeignKey
ALTER TABLE "ExtraContractRequest" ADD CONSTRAINT "ExtraContractRequest_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ExtraContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
