/* Lecture du fichier local d'une saison de contrat, avant toute écriture :
   mêmes règles que l'API admin, produits rangés dans l'ordre du fichier. Le
   catalogue est fictif : le vrai contrat reste hors du dépôt. */

import { describe, it, expect } from 'vitest';
import { seasonFromFile } from '../../prisma/import-extra-contract-season.js';

const CONTRAT = { id: 'contrat-de-test-0001', label: 'Contrat épicerie' };

const fichier = (champs = {}) => ({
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
  it('prend les dates passées en option, et nomme la saison d\'après le contrat et l\'année', () => {
    const saison = seasonFromFile(fichier(), { contrat: CONTRAT, dates: ['2027-09-01', '2027-06-02'] });

    expect(saison).toMatchObject({
      contractId: 'contrat-de-test-0001',
      label: 'Contrat épicerie 2027',
      maxPaymentCount: 2,
      chequePayee: 'Ferme fictive',
      producerName: 'Ferme fictive',
      dates: ['2027-09-01', '2027-06-02'],
    });
  });

  it('garde les dates du fichier sans option, et un libellé imposé', () => {
    const saison = seasonFromFile(fichier(), { contrat: CONTRAT, label: 'Épicerie essai' });

    expect(saison.dates).toEqual(['2026-06-03', '2026-09-02']);
    expect(saison.label).toBe('Épicerie essai');
  });

  it('range les produits dans l\'ordre du fichier, famille absente et descriptif vide compris', () => {
    expect(seasonFromFile(fichier(), { contrat: CONTRAT }).products).toEqual([
      { family: 'Farines', label: 'Farine A', description: '1 kg', unitPriceCents: 350, position: 0 },
      { family: 'Farines', label: 'Farine B', description: null, unitPriceCents: 1200, position: 1 },
      { family: null, label: 'Son', description: '500 g', unitPriceCents: 200, position: 2 },
    ]);
  });

  it('refuse un prix qui n\'est pas en centimes entiers, en nommant le produit', () => {
    const contenu = fichier();
    contenu.families[0].products[1].unitPriceCents = 12.5;

    expect(() => seasonFromFile(contenu, { contrat: CONTRAT })).toThrow('Produit 2 (Farine B) : Prix en centimes : nombre entier requis');
  });

  it('refuse une date invalide ou en double', () => {
    expect(() => seasonFromFile(fichier(), { contrat: CONTRAT, dates: ['2027-02-30'] })).toThrow('Date 1 : Date invalide');
    expect(() => seasonFromFile(fichier(), { contrat: CONTRAT, dates: ['2027-06-02', '2027-06-02'] })).toThrow('en double');
  });

  it('refuse un fichier sans ordre des chèques ou sans produit, et une lecture sans contrat', () => {
    expect(() => seasonFromFile(fichier({ payment: { chequeCounts: [1] } }), { contrat: CONTRAT })).toThrow('Saison : Bénéficiaire des règlements requis');
    expect(() => seasonFromFile(fichier({ families: [] }), { contrat: CONTRAT })).toThrow('Aucun produit');
    expect(() => seasonFromFile(fichier())).toThrow('Saison : Choisissez le contrat');
  });
});
