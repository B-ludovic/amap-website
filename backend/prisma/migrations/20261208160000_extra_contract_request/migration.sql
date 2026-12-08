-- CreateEnum
CREATE TYPE "ExtraContractKind" AS ENUM ('EGGS', 'GROCERY');

-- CreateTable
CREATE TABLE "ExtraContractRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "ExtraContractKind" NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "message" TEXT,
    "adminNotes" TEXT,
    "processedAt" TIMESTAMP(3),
    "processedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContractRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExtraContractRequest_kind_status_idx" ON "ExtraContractRequest"("kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractRequest_userId_kind_key" ON "ExtraContractRequest"("userId", "kind");

-- AddForeignKey
ALTER TABLE "ExtraContractRequest" ADD CONSTRAINT "ExtraContractRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

