/* Écran du récapitulatif producteur : un bon par livraison, avec les seuls
   produits commandés ce jour-là, dans l'ordre de la saison. */

import { describe, it, expect } from 'vitest';
import { deliverySheets } from '../../src/lib/extraContractSeasons.js';

const recap = {
  dates: [
    { id: 'juin', date: '2027-06-01T22:00:00.000Z', totalCents: 1025 },
    { id: 'sept', date: '2027-08-31T22:00:00.000Z', totalCents: 2800 },
    { id: 'oct', date: '2027-10-26T22:00:00.000Z', totalCents: 0 },
  ],
  products: [
    { id: 'farine', family: 'Farine de blé T80', label: '1 kg', cells: { juin: { quantity: 4, amountCents: 1025 } }, quantity: 4, amountCents: 1025 },
    { id: 'pates', family: 'Pâtes sèches', label: '2 kg', cells: { sept: { quantity: 2, amountCents: 2800 } }, quantity: 2, amountCents: 2800 },
  ],
};

describe('Bons de livraison', () => {
  it('donne un bon par date, avec les produits commandés ce jour-là et leur montant', () => {
    const bons = deliverySheets(recap);

    expect(bons.map((bon) => bon.id)).toEqual(['juin', 'sept', 'oct']);
    expect(bons[0]).toEqual({
      id: 'juin',
      date: '2027-06-01T22:00:00.000Z',
      totalCents: 1025,
      lines: [{ id: 'farine', family: 'Farine de blé T80', label: '1 kg', quantity: 4, amountCents: 1025 }],
    });
    expect(bons[1].lines.map((ligne) => ligne.id)).toEqual(['pates']);
  });

  it('garde une livraison sans commande, vide', () => {
    expect(deliverySheets(recap)[2]).toMatchObject({ id: 'oct', totalCents: 0, lines: [] });
  });
});
