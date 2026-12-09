import { prisma } from '../config/database.js';
import { parisYear } from '../utils/parisDate.js';
import { EXTRA_CONTRACTS } from '../config/extraContracts.js';

/* Numéro d'une commande acceptée, sur le patron de subscriptionNumber.service.js :
   le plus grand numéro attribué plus un, jamais leur nombre (une purge le ferait
   redescendre), et un nouvel essai quand deux acceptations se croisent. */

const MAX_ATTEMPTS = 5;

// L'année est celle de la saison, prise sur sa première livraison.
export const orderNumberPrefix = (kind, firstDelivery) => `${EXTRA_CONTRACTS[kind].numberPrefix}-${parisYear(firstDelivery)}-`;

// Maximum arithmétique : l'ordre alphabétique mettrait EPI-2027-1000 avant EPI-2027-999.
const nextNumber = async (tx, prefix) => {
  const existing = await tx.extraContractOrder.findMany({
    where: { number: { startsWith: prefix } },
    select: { number: true },
  });

  const highest = existing.reduce((max, { number }) => {
    const value = Number.parseInt(number.slice(prefix.length), 10);
    return Number.isNaN(value) ? max : Math.max(max, value);
  }, 0);

  return `${prefix}${String(highest + 1).padStart(3, '0')}`;
};

// Sous l'adapter pg, la colonne fautive est dans cause.constraint.fields, entre guillemets.
const isNumberCollision = (error) => (
  error?.code === 'P2002'
  && (error.meta?.driverAdapterError?.cause?.constraint?.fields ?? [])
    .some((champ) => champ.replaceAll('"', '') === 'number')
);

/* `accept(tx, numberFor)` fait ses contrôles et son écriture dans la transaction ;
   numberFor(prefix) lui donne le numéro libre à cet instant. */
export const acceptWithNumber = async (accept) => {
  let lastError;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction((tx) => accept(tx, (prefix) => nextNumber(tx, prefix)));
    } catch (error) {
      if (!isNumberCollision(error)) throw error;
      lastError = error;
    }
  }

  throw lastError;
};
