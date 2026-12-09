/* Récapitulatif d'une saison pour le producteur : quantités et montants par
   produit et par livraison, montants tirés du prix copié sur chaque ligne,
   produits jamais commandés écartés, et la grille CSV du contrat. */

import { describe, it, expect } from 'vitest';
import { summarize, summaryCsv } from '../../src/services/extraContractSummary.service.js';
import { toCsv } from '../../src/utils/csv.js';

const juin = { id: 'juin', date: new Date('2027-06-01T22:00:00.000Z') };
const sept = { id: 'sept', date: new Date('2027-08-31T22:00:00.000Z') };

// Dans l'ordre de la saison.
const farine = { id: 'farine', family: 'Farine de blé T80', label: '1 kg' };
const miel = { id: 'miel', family: null, label: 'Miel' };
const pates = { id: 'pates', family: 'Pâtes sèches', label: '2 kg' };

const ligne = (productId, dateId, quantity, unitPriceCents) => ({ productId, dateId, quantity, unitPriceCents });

describe('Totaux par produit et par livraison', () => {
  const recap = summarize([juin, sept], [farine, miel, pates], [
    ligne('pates', 'sept', 2, 1400),
    ligne('farine', 'juin', 3, 250),
    // Même produit, prix changé entre deux commandes.
    ligne('farine', 'juin', 1, 275),
    ligne('farine', 'sept', 4, 250),
  ]);

  it('additionne les quantités et prend le prix copié sur chaque ligne', () => {
    expect(recap.products[0]).toEqual({
      id: 'farine',
      family: 'Farine de blé T80',
      label: '1 kg',
      cells: { juin: { quantity: 4, amountCents: 1025 }, sept: { quantity: 4, amountCents: 1000 } },
      quantity: 8,
      amountCents: 2025,
    });
  });

  it('garde l\'ordre de la saison et écarte un produit jamais commandé', () => {
    expect(recap.products.map((produit) => produit.id)).toEqual(['farine', 'pates']);
  });

  it('donne le montant de chaque livraison et de la saison', () => {
    expect(recap.dates).toEqual([
      { id: 'juin', date: juin.date, totalCents: 1025 },
      { id: 'sept', date: sept.date, totalCents: 3800 },
    ]);
    expect(recap.totalCents).toBe(4825);
  });

  it('garde une livraison sans commande, à zéro', () => {
    const vide = summarize([juin, sept], [farine], [ligne('farine', 'sept', 1, 250)]);

    expect(vide.dates[0].totalCents).toBe(0);
    expect(vide.products[0].cells).toEqual({ sept: { quantity: 1, amountCents: 250 } });
  });
});

describe('Grille CSV du contrat', () => {
  it('met une colonne par livraison à sa date de Paris, puis le total et le montant', () => {
    const { header, rows } = summaryCsv(summarize([juin, sept], [farine, miel, pates], [
      ligne('farine', 'juin', 3, 335),
      ligne('pates', 'sept', 2, 1400),
      ligne('miel', 'juin', 1, 5),
    ]));

    expect(header).toEqual(['Famille', 'Produit', '02/06/2027', '01/09/2027', 'Total', 'Montant (€)']);
    expect(rows).toEqual([
      ['Farine de blé T80', '1 kg', 3, 0, 3, '10,05'],
      ['', 'Miel', 1, 0, 1, '0,05'],
      ['Pâtes sèches', '2 kg', 0, 2, 2, '28,00'],
      ['', 'Montant de la livraison (€)', '10,10', '28,00', '', '38,10'],
    ]);
  });

  it('neutralise une formule glissée dans un libellé', () => {
    const piege = { id: 'piege', family: '=HYPERLINK("x")', label: '+33612345678' };
    const { header, rows } = summaryCsv(summarize([juin], [piege], [ligne('piege', 'juin', 1, 100)]));

    expect(toCsv(header, rows).split('\r\n')[1]).toBe('"\'=HYPERLINK(""x"")";"\'+33612345678";"1";"1";"1,00"');
  });
});
