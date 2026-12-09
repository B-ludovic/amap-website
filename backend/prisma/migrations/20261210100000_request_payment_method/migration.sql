-- Virements : le moyen choisi dans la demande, et l'avis qui précède un virement.
ALTER TYPE "EmailKind" ADD VALUE 'TRANSFER_DUE_NOTICE';

ALTER TABLE "SubscriptionRequest" ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CHEQUE';
