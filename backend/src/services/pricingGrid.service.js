import { prisma } from '../config/database.js';
import { HttpBadRequestError } from '../utils/httpErrors.js';
import { parisLongDate } from '../utils/parisDate.js';

// Grille en vigueur à une date : début du contrat saisi par l'admin, jour de la demande sinon.
export async function findGridInForce(at) {
  const date = new Date(at);

  const grid = await prisma.pricingGrid.findFirst({
    where: { effectiveFrom: { lte: date } },
    orderBy: { effectiveFrom: 'desc' },
  });

  if (!grid) {
    throw new HttpBadRequestError(`Aucune grille tarifaire n'est en vigueur au ${parisLongDate(date)}`);
  }

  return grid;
}

// Grilles du registre, la plus récente d'abord, pour en choisir plusieurs sans une requête par date.
export const listGridsNewestFirst = () => prisma.pricingGrid.findMany({ orderBy: { effectiveFrom: 'desc' } });

// Même choix que findGridInForce, sur des grilles triées la plus récente d'abord.
export const gridAt = (grids, at) => grids.find((grid) => grid.effectiveFrom <= new Date(at));
