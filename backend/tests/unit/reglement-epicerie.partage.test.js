/* Règlement d'une commande épicerie en 2 fois : le 1er arrondi à l'euro, le 2e
   prend le reste ; possible seulement si la livraison du 2e règlement suit la
   première livraison commandée et si chaque part vaut quelque chose. */

import { describe, it, expect } from 'vitest';
import { canPayInTwo, splitInTwo } from '../../src/utils/extraContractPayments.js';

const mars = new Date('2027-03-02T23:00:00Z');
const juin = new Date('2027-06-01T22:00:00Z');

describe('Partage en 2 règlements', () => {
  it('arrondit le 1er à l\'euro et laisse les centimes au 2e', () => {
    expect(splitInTwo(14730)).toEqual([7400, 7330]);
    expect(splitInTwo(14700)).toEqual([7400, 7300]);
    expect(splitInTwo(14760)).toEqual([7400, 7360]);
    expect(splitInTwo(1800)).toEqual([900, 900]);
    expect(splitInTwo(150)).toEqual([100, 50]);
  });

  it('accepte 2 fois quand la livraison du 2e règlement suit la première livraison commandée', () => {
    expect(canPayInTwo({ totalCents: 1800, firstDelivery: mars, secondPaymentDelivery: juin })).toBe(true);
  });

  it('refuse 2 fois le jour même, après, sans livraison désignée ou sans livraison commandée', () => {
    expect(canPayInTwo({ totalCents: 1800, firstDelivery: juin, secondPaymentDelivery: juin })).toBe(false);
    expect(canPayInTwo({ totalCents: 1800, firstDelivery: juin, secondPaymentDelivery: mars })).toBe(false);
    expect(canPayInTwo({ totalCents: 1800, firstDelivery: mars, secondPaymentDelivery: null })).toBe(false);
    expect(canPayInTwo({ totalCents: 1800, firstDelivery: null, secondPaymentDelivery: juin })).toBe(false);
  });

  it('refuse 2 fois quand une part vaudrait zéro', () => {
    expect(canPayInTwo({ totalCents: 80, firstDelivery: mars, secondPaymentDelivery: juin })).toBe(false);
    expect(canPayInTwo({ totalCents: 200, firstDelivery: mars, secondPaymentDelivery: juin })).toBe(true);
  });
});
