import { prisma } from '../config/database.js';
import { HttpBadRequestError } from '../utils/httpErrors.js';

// Un contrat prend la grille en vigueur à sa date de début, pas au jour de sa saisie.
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
