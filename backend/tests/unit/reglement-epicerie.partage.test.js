/* Règlement d'une commande épicerie en 2 fois : le 1er arrondi à l'euro, le 2e
   prend le reste ; possible seulement si chaque part vaut quelque chose. */

import { describe, it, expect } from 'vitest';
import { canPayInTwo, splitInTwo } from '../../src/utils/extraContractPayments.js';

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
