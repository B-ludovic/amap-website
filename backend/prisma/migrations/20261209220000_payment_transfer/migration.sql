-- Virements : un moyen par ligne de règlement, l'état « attendu », et une date
-- de réception vide tant qu'un virement n'est pas arrivé.
CREATE TYPE "PaymentMethod" AS ENUM ('CHEQUE', 'TRANSFER');

ALTER TYPE "AuditAction" ADD VALUE 'RECORD_TRANSFER_SCHEDULE';

ALTER TYPE "PaymentStatus" ADD VALUE 'EXPECTED';

ALTER TABLE "Payment" ADD COLUMN "method" "PaymentMethod" NOT NULL DEFAULT 'CHEQUE',
ALTER COLUMN "receivedAt" DROP NOT NULL;
