/* Règlement d'une commande épicerie en 2 fois : le 1er arrondi à l'euro, le 2e
   prend le reste ; possible seulement si chaque part vaut quelque chose. Le 2e
   tombe un mois après la première livraison commandée, au même quantième. */

import { describe, it, expect } from 'vitest';
import { addMonths, canPayInTwo, secondDueDate, splitInTwo } from '../../src/utils/extraContractPayments.js';

describe('Partage en 2 règlements', () => {
  it('arrondit le 1er à l\'euro et laisse les centimes au 2e', () => {
    expect(splitInTwo(14730)).toEqual([7400, 7330]);
    expect(splitInTwo(14700)).toEqual([7400, 7300]);
    expect(splitInTwo(14760)).toEqual([7400, 7360]);
    expect(splitInTwo(1800)).toEqual([900, 900]);
    expect(splitInTwo(150)).toEqual([100, 50]);
  });

  it('accepte 2 fois dès que chaque part vaut quelque chose', () => {
    expect(canPayInTwo(1800)).toBe(true);
    expect(canPayInTwo(101)).toBe(true);
  });

  it('refuse 2 fois quand une part vaudrait zéro', () => {
    expect(canPayInTwo(80)).toBe(false);
    expect(canPayInTwo(100)).toBe(false);
    expect(canPayInTwo(0)).toBe(false);
  });
});

describe('Mois ajoutés au jour du 1er règlement', () => {
  it('garde le même quantième', () => {
    expect(addMonths('2027-06-02', 1)).toBe('2027-07-02');
  });

  it('ramène un quantième absent au dernier jour du mois, années bissextiles comprises', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonths('2027-08-31', 1)).toBe('2027-09-30');
  });

  it('passe d\'une année à la suivante', () => {
    expect(addMonths('2027-12-15', 1)).toBe('2028-01-15');
    expect(addMonths('2027-11-30', 2)).toBe('2028-01-30');
  });

  it('date le 2e règlement un mois après la livraison qui porte le 1er, à minuit heure de Paris', () => {
    expect(secondDueDate(new Date('2027-01-30T23:00:00.000Z')).toISOString()).toBe('2027-02-27T23:00:00.000Z');
    expect(secondDueDate(new Date('2027-06-01T22:00:00.000Z')).toISOString()).toBe('2027-07-01T22:00:00.000Z');
  });
});
