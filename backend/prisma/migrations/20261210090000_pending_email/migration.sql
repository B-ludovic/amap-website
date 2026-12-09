-- AlterEnum
ALTER TYPE "EmailKind" ADD VALUE 'EMAIL_CHANGE_CONFIRMATION';
ALTER TYPE "EmailKind" ADD VALUE 'EMAIL_CHANGED';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "pendingEmail" TEXT,
ADD COLUMN     "pendingEmailToken" TEXT,
ADD COLUMN     "pendingEmailTokenExpiry" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "User_pendingEmailToken_key" ON "User"("pendingEmailToken");
