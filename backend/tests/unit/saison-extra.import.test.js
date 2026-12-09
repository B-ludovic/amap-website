/* Lecture du fichier local d'une saison œufs ou épicerie, avant toute écriture :
   mêmes règles que l'API admin, produits rangés dans l'ordre du fichier. Le
   catalogue est fictif : le vrai contrat reste hors du dépôt. */

import { describe, it, expect } from 'vitest';
import { seasonFromFile } from '../../prisma/import-extra-contract-season.js';

const fichier = (champs = {}) => ({
  kind: 'GROCERY',
  producer: { name: 'Ferme fictive' },
  dates: ['2026-06-03', '2026-09-02'],
  payment: { chequePayee: 'Ferme fictive', chequeCounts: [1, 2] },
  families: [
    { name: 'Farines', products: [
      { label: 'Farine A', description: '1 kg', unitPriceCents: 350 },
      { label: 'Farine B', description: null, unitPriceCents: 1200 },
    ] },
    { name: null, products: [{ label: 'Son', description: '500 g', unitPriceCents: 200 }] },
  ],
  ...champs,
});

describe('Saison lue dans le fichier local', () => {
  it('prend les dates passées en option, et nomme la saison d\'après la sorte et l\'année', () => {
    const saison = seasonFromFile(fichier(), { dates: ['2027-09-01', '2027-06-02'] });

    expect(saison).toMatchObject({
      kind: 'GROCERY',
      label: 'Contrat épicerie 2027',
      maxPaymentCount: 2,
      chequePayee: 'Ferme fictive',
      producerName: 'Ferme fictive',
      dates: ['2027-09-01', '2027-06-02'],
    });
  });

  it('garde les dates du fichier sans option, et un libellé imposé', () => {
    const saison = seasonFromFile(fichier(), { label: 'Épicerie essai' });

    expect(saison.dates).toEqual(['2026-06-03', '2026-09-02']);
    expect(saison.label).toBe('Épicerie essai');
  });

  it('range les produits dans l\'ordre du fichier, famille absente et descriptif vide compris', () => {
    expect(seasonFromFile(fichier()).products).toEqual([
      { family: 'Farines', label: 'Farine A', description: '1 kg', unitPriceCents: 350, position: 0 },
      { family: 'Farines', label: 'Farine B', description: null, unitPriceCents: 1200, position: 1 },
      { family: null, label: 'Son', description: '500 g', unitPriceCents: 200, position: 2 },
    ]);
  });

  it('refuse un prix qui n\'est pas en centimes entiers, en nommant le produit', () => {
    const contenu = fichier();
    contenu.families[0].products[1].unitPriceCents = 12.5;

    expect(() => seasonFromFile(contenu)).toThrow('Produit 2 (Farine B) : Prix en centimes : nombre entier requis');
  });

  it('refuse une date invalide ou en double', () => {
    expect(() => seasonFromFile(fichier(), { dates: ['2027-02-30'] })).toThrow('Date 1 : Date invalide');
    expect(() => seasonFromFile(fichier(), { dates: ['2027-06-02', '2027-06-02'] })).toThrow('en double');
  });

  it('refuse un fichier sans ordre des chèques, sans produit ou d\'une sorte inconnue', () => {
    expect(() => seasonFromFile(fichier({ payment: { chequeCounts: [1] } }))).toThrow('Saison : Bénéficiaire des règlements requis');
    expect(() => seasonFromFile(fichier({ families: [] }))).toThrow('Aucun produit');
    expect(() => seasonFromFile(fichier({ kind: 'MIEL' }))).toThrow('Saison : Contrat inconnu');
  });
});
