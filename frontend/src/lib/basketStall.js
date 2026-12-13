/* Étal du panier de la semaine : ce que la page calcule à partir du panier et
   des produits des fermes présentes ce mercredi. */

import { SEASONS, labelOf } from './productLabels';
import { plural } from './format';

export const BOTH_SIZES = ['SMALL', 'LARGE'];

const SIZE_NAMES = { SMALL: 'Petit panier', LARGE: 'Grand panier' };
export const sizeName = (size) => SIZE_NAMES[size];

export function itemName(item) {
  return item.product?.name ?? item.customProductName ?? 'Produit retiré du catalogue';
}

const seasonName = (season) => labelOf(SEASONS, season).toLocaleLowerCase('fr-FR');

export function groupTitle(kind, season, neighbours) {
  if (kind === 'SEASON') return `De saison : ${seasonName(season)}`;
  if (kind === 'NEIGHBOURS') return `Saisons voisines : ${neighbours.map(seasonName).join(', ')}`;
  return 'Le reste';
}

export function absentLine(names) {
  if (names.length === 0) return null;
  return `${plural(names.length, 'Absente', 'Absentes')} ce mercredi : ${names.join(', ')}.`;
}

export function sizeCount(items, size) {
  const count = items.filter((item) => item.basketSizes.includes(size)).length;
  return `${sizeName(size)} : ${count} ${plural(count, 'produit', 'produits')}`;
}

// Le clic suit les formules de la fiche ; une fiche sans formule vaut les deux.
export function sizesOnAdd(product) {
  const sizes = BOTH_SIZES.filter((size) => product.basketSizes?.includes(size));
  return sizes.length > 0 ? sizes : BOTH_SIZES;
}

// Vide : le produit sort du panier.
export function toggledSizes(sizes, size) {
  return BOTH_SIZES.filter((value) => (value === size ? !sizes.includes(value) : sizes.includes(value)));
}

export function stallProductIds(stall) {
  return new Set(stall.farms.flatMap((farm) => farm.groups.flatMap((group) => group.products.map((product) => product.id))));
}

// Chaque entrée du panier trouve sa place : sur sa tuile, avec les ajouts à la main, ou hors de l'étal.
const DAY_MS = 24 * 60 * 60 * 1000;

// Le mercredi qui suit, au format du champ de date (les paniers sont datés à midi UTC du jour de Paris).
export function weekAfter(distributionDate) {
  return new Date(new Date(distributionDate).getTime() + 7 * DAY_MS).toISOString().slice(0, 10);
}

export function placeItems(items, stall) {
  const atStall = stallProductIds(stall);
  const byProduct = new Map();
  const custom = [];
  const gone = [];

  for (const item of items) {
    if (item.productId && atStall.has(item.productId) && !byProduct.has(item.productId)) {
      byProduct.set(item.productId, item);
    } else if (!item.productId && item.customProductName) {
      custom.push(item);
    } else {
      gone.push(item);
    }
  }

  const byName = (a, b) => itemName(a).localeCompare(itemName(b), 'fr', { sensitivity: 'base' });
  return { byProduct, custom: custom.sort(byName), gone: gone.sort(byName) };
}
