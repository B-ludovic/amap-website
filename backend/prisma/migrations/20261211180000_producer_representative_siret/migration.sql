-- Exploitant·e et SIRET de la ferme, imprimés sur les autres contrats.
ALTER TABLE "Producer" ADD COLUMN "representative" TEXT,
  ADD COLUMN "siret" TEXT;
