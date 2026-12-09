/* Commandes d'une saison vues par l'équipe : les commandes en attente d'abord,
   un compteur par statut, et le détail de chaque commande rangé par livraison
   avec son total. */

import { describe, it, expect } from 'vitest';
import { ORDER_FILTERS, filterOrders, orderCounts } from '../../src/lib/extraContractSeasons.js';
import { linesByDate } from '../../src/lib/extraContractOrder.js';

const commandes = [
  { id: 'a', status: 'PENDING' },
  { id: 'b', status: 'ACCEPTED' },
  { id: 'c', status: 'PENDING' },
  { id: 'd', status: 'WITHDRAWN' },
];

describe('Filtres de la liste', () => {
  it('ouvrent sur les commandes en attente', () => {
    expect(ORDER_FILTERS[0].key).toBe('PENDING');
    expect(ORDER_FILTERS.map((filtre) => filtre.key)).toEqual(['PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'ALL']);
  });

  it('gardent l\'ordre reçu, et « Toutes » rend tout', () => {
    expect(filterOrders(commandes, 'PENDING').map((c) => c.id)).toEqual(['a', 'c']);
    expect(filterOrders(commandes, 'REJECTED')).toEqual([]);
    expect(filterOrders(commandes, 'ALL')).toBe(commandes);
  });

  it('comptent chaque statut, zéro compris', () => {
    expect(orderCounts(commandes)).toEqual({ PENDING: 2, ACCEPTED: 1, REJECTED: 0, WITHDRAWN: 1, ALL: 4 });
    expect(orderCounts([])).toEqual({ PENDING: 0, ACCEPTED: 0, REJECTED: 0, WITHDRAWN: 0, ALL: 0 });
  });
});

describe('Détail d\'une commande par livraison', () => {
  const ligne = (productId, date, quantity, unitPriceCents) => ({ productId, date, quantity, unitPriceCents, label: productId });

  it('regroupe les lignes d\'une même date, dans l\'ordre reçu, avec le total de chaque livraison', () => {
    const juin = '2027-06-01T22:00:00.000Z';
    const septembre = '2027-08-31T22:00:00.000Z';
    const livraisons = linesByDate([
      ligne('confiture', juin, 2, 450),
      ligne('miel', juin, 1, 900),
      ligne('confiture', septembre, 3, 450),
    ]);

    expect(livraisons).toEqual([
      { date: juin, lines: [ligne('confiture', juin, 2, 450), ligne('miel', juin, 1, 900)], totalCents: 1800 },
      { date: septembre, lines: [ligne('confiture', septembre, 3, 450)], totalCents: 1350 },
    ]);
  });

  it('ne rend rien pour une commande sans ligne', () => {
    expect(linesByDate([])).toEqual([]);
  });
});
