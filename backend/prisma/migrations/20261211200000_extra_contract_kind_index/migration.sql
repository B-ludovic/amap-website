-- Le code ne lit plus l'ancienne sorte : ses index partent, les colonnes restent jusqu'à la suppression.
DROP INDEX "ExtraContractRequest_userId_kind_key";
DROP INDEX "ExtraContractRequest_kind_status_idx";
DROP INDEX "ExtraContractSeason_kind_status_idx";
