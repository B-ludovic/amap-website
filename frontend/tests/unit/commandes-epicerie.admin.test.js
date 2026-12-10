/* Commandes d'une saison vues par l'équipe : les commandes en attente d'abord,
   un compteur par statut, le détail de chaque commande rangé par livraison
   avec son total, et la date du 2e règlement choisie à l'acceptation, 1 à 2
   mois après la première livraison. */

import { describe, it, expect } from 'vitest';
import { ORDER_FILTERS, filterOrders, orderCounts } from '../../src/lib/extraContractSeasons.js';
import {
  addMonths,
  firstDeliveryDay,
  inSecondPaymentWindow,
  linesByDate,
  secondPaymentHint,
  secondPaymentWindow,
} from '../../src/lib/extraContractOrder.js';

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

describe('Date du 2e règlement', () => {
  const NBSP = '\u00a0';

  it('part du jour de la première livraison de la commande', () => {
    expect(firstDeliveryDay({ lines: [{ date: new Date(2027, 5, 2) }, { date: new Date(2027, 8, 1) }] })).toBe('2027-06-02');
  });

  it('s\'ouvre 1 mois après et se ferme 2 mois après, bornes comprises, comme le serveur', () => {
    expect(secondPaymentWindow('2027-06-02')).toEqual({ from: '2027-07-02', to: '2027-08-02' });
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(secondPaymentWindow('2027-11-30')).toEqual({ from: '2027-12-30', to: '2028-01-30' });

    expect(inSecondPaymentWindow('2027-06-02', '2027-07-02')).toBe(true);
    expect(inSecondPaymentWindow('2027-06-02', '2027-08-02')).toBe(true);
    expect(inSecondPaymentWindow('2027-06-02', '2027-07-01')).toBe(false);
    expect(inSecondPaymentWindow('2027-06-02', '2027-08-03')).toBe(false);
    expect(inSecondPaymentWindow('2027-06-02', '')).toBe(false);
  });

  it('dit la fenêtre et la première livraison, l\'année de la 1re borne seulement si elle change', () => {
    expect(secondPaymentHint('2027-06-02'))
      .toBe(`Entre le 2 juillet et le 2 août 2027${NBSP}: 1 à 2 mois après la première livraison de l’adhérent, le 2 juin 2027.`);
    expect(secondPaymentHint('2027-11-30'))
      .toBe(`Entre le 30 décembre 2027 et le 30 janvier 2028${NBSP}: 1 à 2 mois après la première livraison de l’adhérent, le 30 novembre 2027.`);
  });
});
