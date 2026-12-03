import { prisma } from '../config/database.js';
import { HttpBadRequestError } from '../utils/httpErrors.js';
import { parisLongDate } from '../utils/parisDate.js';

// Seule écriture de la règle : sur des grilles triées la plus récente d'abord, la première déjà en vigueur à `at`.
export const latestInForce = (grids, at) => grids.find((grid) => grid.effectiveFrom <= new Date(at));

// La même, avec un refus quand aucune grille n'est encore en vigueur à `at`.
export function gridAt(grids, at) {
  const grid = latestInForce(grids, at);

  if (!grid) {
    throw new HttpBadRequestError(`Aucune grille tarifaire n'est en vigueur au ${parisLongDate(new Date(at))}`);
  }

  return grid;
}

// Grilles du registre, la plus récente d'abord, pour en choisir plusieurs sans une requête par date.
export const listGridsNewestFirst = () => prisma.pricingGrid.findMany({ orderBy: { effectiveFrom: 'desc' } });

// Grille en vigueur à une date : début du contrat saisi par l'admin, jour de la demande sinon.
export const findGridInForce = async (at) => gridAt(await listGridsNewestFirst(), at);
