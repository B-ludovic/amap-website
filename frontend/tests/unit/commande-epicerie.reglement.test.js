/* Bloc Règlement du formulaire épicerie : chèque ou virement, en 1 ou 2 fois.
   Le 1er règlement tombe à la première livraison commandée, le 2e un mois plus
   tard, même quantième, ramené au dernier jour du mois ; en 2 fois, le 1er est
   arrondi à l'euro et le 2e prend le reste. La phrase suit le choix. */

import { describe, it, expect } from 'vitest';
import { cellKey, paymentPlan, paymentSentence, splitInTwo } from '../../src/lib/extraContractOrder.js';
import { dayMonth } from '../../src/lib/format.js';

const juin = { id: 'juin', date: new Date(2027, 5, 2) };
const septembre = { id: 'sept', date: new Date(2027, 8, 1) };
const octobre = { id: 'oct', date: new Date(2027, 9, 27) };
const farine = { id: 'farine', label: 'Farine', unitPriceCents: 7365 };
const saison = {
  products: [farine],
  dates: [juin, septembre, octobre],
  maxPaymentCount: 2,
};

const saisie = (...dates) => Object.fromEntries(dates.map((date) => [cellKey('farine', date.id), '1']));
const NBSP = ' ';
const sansInsecables = (texte) => texte.replaceAll(NBSP, ' ');

describe('Partage en 2 règlements', () => {
  it('arrondit le 1er à l\'euro et laisse les centimes au 2e, comme le serveur', () => {
    expect(splitInTwo(14730)).toEqual([7400, 7330]);
    expect(splitInTwo(1800)).toEqual([900, 900]);
    expect(splitInTwo(80)).toEqual([0, 80]);
  });
});

describe('Échéancier de la commande saisie', () => {
  it('propose 2 fois dans une saison qui l\'autorise, le 2e un mois après la première livraison, même quantième', () => {
    const plan = paymentPlan(saison, saisie(juin, octobre), 2);
    expect(plan).toMatchObject({ offersTwo: true, canSplit: true, count: 2 });
    expect(plan.payments).toEqual([{ cents: 7400, date: juin.date }, { cents: 7330, date: new Date(2027, 6, 2) }]);
  });

  it('ramène le 2e au dernier jour du mois et passe l\'année, comme le serveur', () => {
    const plan = (date) => paymentPlan({ ...saison, dates: [{ id: 'juin', date }] }, saisie(juin), 2).payments[1].date;
    expect(plan(new Date(2027, 0, 31))).toEqual(new Date(2027, 1, 28));
    expect(plan(new Date(2028, 0, 31))).toEqual(new Date(2028, 1, 29));
    expect(plan(new Date(2027, 11, 15))).toEqual(new Date(2028, 0, 15));
  });

  it('règle tout à la première livraison commandée en 1 fois', () => {
    const plan = paymentPlan(saison, saisie(septembre, octobre), 1);
    expect(plan.payments).toEqual([{ cents: 14730, date: septembre.date }]);
  });

  it('propose 2 fois quelle que soit la première livraison commandée, la dernière comprise', () => {
    const plan = paymentPlan(saison, saisie(octobre), 2);
    expect(plan).toMatchObject({ canSplit: true, count: 2 });
    expect(plan.payments).toEqual([{ cents: 3700, date: octobre.date }, { cents: 3665, date: new Date(2027, 10, 27) }]);
  });

  it('ne propose pas 2 fois dans une saison en 1 fois, ni avant le premier produit', () => {
    expect(paymentPlan({ ...saison, maxPaymentCount: 1 }, saisie(juin, octobre), 2))
      .toMatchObject({ offersTwo: false, canSplit: false, count: 1 });
    expect(paymentPlan(saison, {}, 2)).toMatchObject({ offersTwo: true, canSplit: false, payments: [] });
  });

  it('ne propose pas 2 fois quand une part vaudrait zéro', () => {
    const petite = { ...saison, products: [{ ...farine, unitPriceCents: 40 }] };
    expect(paymentPlan(petite, saisie(juin, octobre), 2)).toMatchObject({ canSplit: false, count: 1 });
  });
});

describe('Phrase du bloc Règlement', () => {
  it('annonce 1 ou 2 fois tant que le moyen ou les produits manquent', () => {
    expect(paymentSentence(null, paymentPlan(saison, saisie(juin), 1), 'Les Trois Parcelles'))
      .toBe('Règlement en 1 ou 2 fois, par chèque ou par virement.');
    expect(paymentSentence('CHEQUE', paymentPlan(saison, {}, 1), 'Les Trois Parcelles'))
      .toBe('Règlement en 1 ou 2 fois, par chèque ou par virement.');
    expect(paymentSentence(null, paymentPlan({ ...saison, maxPaymentCount: 1 }, {}, 1), 'Les Trois Parcelles'))
      .toBe('Règlement en 1 fois, par chèque ou par virement.');
  });

  it('dit les chèques avec montant, ordre et encaissement', () => {
    expect(sansInsecables(paymentSentence('CHEQUE', paymentPlan(saison, saisie(juin, octobre), 1), 'Les Trois Parcelles')))
      .toBe('1 chèque de 147,30 € à l’ordre de « Les Trois Parcelles », encaissé à votre première livraison, le 2 juin.');
    expect(sansInsecables(paymentSentence('CHEQUE', paymentPlan(saison, saisie(juin, octobre), 2), 'Les Trois Parcelles')))
      .toBe('2 chèques à l’ordre de « Les Trois Parcelles » : 74 €, encaissé à votre première livraison, le 2 juin, puis 73,30 €, encaissé le 2 juillet.');
  });

  it('dit les virements avec montant, compte et échéance', () => {
    expect(sansInsecables(paymentSentence('TRANSFER', paymentPlan(saison, saisie(juin, octobre), 1), 'Les Trois Parcelles')))
      .toBe('1 virement de 147,30 € sur le compte de « Les Trois Parcelles », attendu pour votre première livraison, le 2 juin.');
    expect(sansInsecables(paymentSentence('TRANSFER', paymentPlan(saison, saisie(juin, octobre), 2), 'Les Trois Parcelles')))
      .toBe('2 virements sur le compte de « Les Trois Parcelles » : 74 €, attendu pour votre première livraison, le 2 juin, puis 73,30 €, attendu le 2 juillet.');
  });

  it('garde les guillemets et les deux-points collés au mot par une insécable', () => {
    const phrase = paymentSentence('CHEQUE', paymentPlan(saison, saisie(juin, octobre), 2), 'Les Trois Parcelles');
    expect(phrase).toContain(`«${NBSP}Les Trois Parcelles${NBSP}»${NBSP}:`);
  });
});

describe('Jour et mois dans une phrase', () => {
  it('écrit le 1er et le mois en toutes lettres, sans l\'année', () => {
    expect(dayMonth(new Date(2027, 8, 1))).toBe('1er septembre');
    expect(dayMonth(new Date(2027, 9, 27))).toBe('27 octobre');
  });
});
