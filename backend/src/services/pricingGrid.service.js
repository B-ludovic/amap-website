import { prisma } from '../config/database.js';
import { HttpBadRequestError } from '../utils/httpErrors.js';

// Grille en vigueur à une date : début du contrat saisi par l'admin, jour de la demande sinon.
export async function findGridInForce(at) {
  const date = new Date(at);

  const grid = await prisma.pricingGrid.findFirst({
    where: { effectiveFrom: { lte: date } },
    orderBy: { effectiveFrom: 'desc' },
  });

  if (!grid) {
    const day = date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    throw new HttpBadRequestError(`Aucune grille tarifaire n'est en vigueur au ${day}`);
  }

  return grid;
}
