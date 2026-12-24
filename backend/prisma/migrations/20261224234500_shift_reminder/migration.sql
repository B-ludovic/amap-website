-- AlterEnum
ALTER TYPE "EmailKind" ADD VALUE 'SHIFT_REMINDER';

-- AlterTable
ALTER TABLE "ShiftVolunteer" ADD COLUMN "reminderSentAt" TIMESTAMP(3);
