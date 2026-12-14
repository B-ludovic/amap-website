-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'TOTP_ENABLED';
ALTER TYPE "AuditAction" ADD VALUE 'TOTP_DISABLED';
ALTER TYPE "AuditAction" ADD VALUE 'FAILED_TOTP';
ALTER TYPE "AuditAction" ADD VALUE 'TOTP_RECOVERY_CODE_USED';

-- AlterEnum
ALTER TYPE "EmailKind" ADD VALUE 'TOTP_CHANGED';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN     "totpLastStep" INTEGER,
ADD COLUMN     "totpSecret" TEXT;

-- CreateTable
CREATE TABLE "TotpRecoveryCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "TotpRecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TotpRecoveryCode_userId_idx" ON "TotpRecoveryCode"("userId");

-- AddForeignKey
ALTER TABLE "TotpRecoveryCode" ADD CONSTRAINT "TotpRecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

