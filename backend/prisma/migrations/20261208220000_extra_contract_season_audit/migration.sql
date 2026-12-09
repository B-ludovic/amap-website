-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'CREATE_EXTRA_CONTRACT_SEASON';
ALTER TYPE "AuditAction" ADD VALUE 'UPDATE_EXTRA_CONTRACT_SEASON';
ALTER TYPE "AuditAction" ADD VALUE 'OPEN_EXTRA_CONTRACT_SEASON';
ALTER TYPE "AuditAction" ADD VALUE 'CLOSE_EXTRA_CONTRACT_SEASON';
ALTER TYPE "AuditAction" ADD VALUE 'CREATE_EXTRA_CONTRACT_DATE';
ALTER TYPE "AuditAction" ADD VALUE 'UPDATE_EXTRA_CONTRACT_DATE';
ALTER TYPE "AuditAction" ADD VALUE 'DELETE_EXTRA_CONTRACT_DATE';
ALTER TYPE "AuditAction" ADD VALUE 'CREATE_EXTRA_CONTRACT_PRODUCT';
ALTER TYPE "AuditAction" ADD VALUE 'UPDATE_EXTRA_CONTRACT_PRODUCT';
ALTER TYPE "AuditAction" ADD VALUE 'DELETE_EXTRA_CONTRACT_PRODUCT';

