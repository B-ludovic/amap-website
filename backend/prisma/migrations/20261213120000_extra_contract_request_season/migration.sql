-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'ACCEPT_EXTRA_CONTRACT_REQUEST';
ALTER TYPE "AuditAction" ADD VALUE 'REJECT_EXTRA_CONTRACT_REQUEST';

-- AlterTable
ALTER TABLE "ExtraContractRequest" ADD COLUMN     "seasonId" TEXT;

-- CreateIndex
CREATE INDEX "ExtraContractRequest_seasonId_idx" ON "ExtraContractRequest"("seasonId");

-- AddForeignKey
ALTER TABLE "ExtraContractRequest" ADD CONSTRAINT "ExtraContractRequest_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "ExtraContractSeason"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Reprise : un intérêt contacté redevient une demande en attente, sans accord ; un intérêt archivé devient une demande non retenue.
UPDATE "ExtraContractRequest" SET "status" = 'PENDING', "processedAt" = NULL, "processedBy" = NULL WHERE "status" = 'IN_PROGRESS';
UPDATE "ExtraContractRequest" SET "status" = 'REJECTED' WHERE "status" = 'ARCHIVED';
