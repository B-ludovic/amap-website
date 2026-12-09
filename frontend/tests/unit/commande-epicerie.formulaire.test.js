/* Formulaire de commande du contrat épicerie : la quantité saisie reste un
   entier de deux chiffres, totaux et lignes ne comptent que les cases de la
   saison lue, la page montre une commande vivante avant tout, et la carte de
   /compte mène au formulaire quand une saison est ouverte. */

import { describe, it, expect } from 'vitest';
import {
  cellKey,
  cellsTotal,
  cleanQuantity,
  liveOrder,
  orderLines,
  orderPageState,
  quantitiesFromOrder,
  shortDay,
} from '../../src/lib/extraContractOrder.js';
import { deliveryDay } from '../../src/lib/extraContractSeasons.js';
import { extraContractsView } from '../../src/lib/extraContracts.js';

const juin = { id: 'juin', date: new Date(2027, 5, 2) };
const septembre = { id: 'sept', date: new Date(2027, 8, 1) };
const confiture = { id: 'confiture', family: 'Confitures', label: 'Confiture', unitPriceCents: 450 };
const miel = { id: 'miel', family: 'Miels', label: 'Miel', unitPriceCents: 900 };
const saison = { id: 'saison', products: [confiture, miel], dates: [juin, septembre] };

const saisie = {
  [cellKey('confiture', 'juin')]: '2',
  [cellKey('confiture', 'sept')]: '',
  [cellKey('miel', 'sept')]: '1',
  [cellKey('miel', 'retiree')]: '5',
  [cellKey('retire', 'juin')]: '3',
};

describe('Quantité saisie', () => {
  it.each([
    ['3', '3'],
    ['12', '12'],
    ['123', '12'],
    ['-4', '4'],
    ['2,5', '25'],
    ['abc', ''],
    ['', ''],
  ])('« %s » devient « %s »', (texte, attendu) => {
    expect(cleanQuantity(texte)).toBe(attendu);
  });
});

describe('Totaux et lignes envoyées', () => {
  it('additionne par date, par famille et pour le contrat, sans les cases hors saison', () => {
    expect(cellsTotal(saison.products, saison.dates, saisie)).toEqual({ cents: 1800, chosen: 2 });
    expect(cellsTotal(saison.products, [juin], saisie).cents).toBe(900);
    expect(cellsTotal(saison.products, [septembre], saisie).cents).toBe(900);
    expect(cellsTotal([confiture], saison.dates, saisie)).toEqual({ cents: 900, chosen: 1 });
    expect(cellsTotal(saison.products, saison.dates, {})).toEqual({ cents: 0, chosen: 0 });
  });

  it('n\'envoie que les cases remplies de la saison, dans son ordre', () => {
    expect(orderLines(saison, saisie)).toEqual([
      { productId: 'confiture', dateId: 'juin', quantity: 2 },
      { productId: 'miel', dateId: 'sept', quantity: 1 },
    ]);
  });

  it('rouvre le formulaire avec les quantités d\'une commande retirée', () => {
    const commande = { lines: [{ productId: 'miel', dateId: 'sept', quantity: 3 }] };
    expect(quantitiesFromOrder(commande)).toEqual({ [cellKey('miel', 'sept')]: '3' });
  });
});

describe('État de la page', () => {
  const commande = (status, seasonId = 'saison') => ({ id: status, status, season: { id: seasonId } });
  const base = { season: saison, contract: { contactRequired: false }, orders: [], emailVerified: true };

  it('formulaire quand rien ne s\'y oppose', () => {
    expect(orderPageState(base)).toEqual({ state: 'FORM' });
  });

  it('saison fermée, contact requis, adresse non confirmée, plus aucune date', () => {
    expect(orderPageState({ ...base, season: null }).state).toBe('CLOSED');
    expect(orderPageState({ ...base, contract: { contactRequired: true } }).state).toBe('CONTACT');
    expect(orderPageState({ ...base, emailVerified: false }).state).toBe('UNVERIFIED');
    expect(orderPageState({ ...base, season: { ...saison, dates: [] } }).state).toBe('NO_DATES');
  });

  it('une commande vivante de la saison passe avant tout, une retirée ou d\'une autre saison non', () => {
    const enAttente = commande('PENDING');
    expect(orderPageState({ ...base, orders: [commande('WITHDRAWN'), enAttente], contract: { contactRequired: true } }))
      .toEqual({ state: 'PENDING', order: enAttente });
    expect(orderPageState({ ...base, orders: [commande('ACCEPTED')], emailVerified: false }).state).toBe('ACCEPTED');
    expect(orderPageState({ ...base, orders: [commande('REJECTED'), commande('PENDING', 'ancienne')] }).state).toBe('FORM');
    expect(liveOrder(null, 'saison')).toBeNull();
  });
});

describe('Dates affichées', () => {
  it('écrit le premier du mois « 1er », en court sur les cases et en long au récapitulatif', () => {
    expect([shortDay(juin.date), shortDay(septembre.date)]).toEqual(['2 juin', '1er sept.']);
    expect(deliveryDay(septembre.date)).toBe('Mercredi 1er septembre 2027');
  });
});

describe('Entrée depuis /compte', () => {
  const contrat = (kind, label, champs = {}) => ({
    kind, label, status: 'SOON', contactRequired: false, myRequest: null, season: null, ...champs,
  });
  const ouverte = { id: 's1', label: 'Contrat épicerie 2027' };

  it('une saison épicerie ouverte remplace l\'intérêt par le formulaire ; les œufs n\'en ont pas encore', () => {
    const vue = extraContractsView([
      contrat('EGGS', 'Contrat œufs', { season: { id: 's2', label: 'Œufs 2027' } }),
      contrat('GROCERY', 'Contrat épicerie', { season: ouverte, myRequest: { status: 'PENDING', createdAt: '2026-12-01' } }),
    ], 'contact@auxptitspois.test');

    expect(vue.items[0].action).toBe('INTEREST');
    expect(vue.items[1]).toEqual({
      kind: 'GROCERY',
      label: 'Contrat épicerie',
      availability: 'Commandes ouvertes',
      action: 'ORDER',
      text: 'Contrat épicerie 2027',
      href: '/compte/contrat-epicerie',
    });
  });

  it('le contact requis l\'emporte sur une saison ouverte', () => {
    const vue = extraContractsView([contrat('GROCERY', 'Contrat épicerie', { season: ouverte, contactRequired: true })], 'x@y.test');
    expect(vue.items[0].action).toBe('CONTACT');
  });
});
