/* Un autre contrat validé est payé quand chacun de ses règlements est en main
   ou remis à la ferme (chèque), ou reçu (virement). Un seul règlement attendu,
   rejeté, manquant, rendu ou annulé le laisse en attente de paiement. */

import { describe, it, expect } from 'vitest';
import { isPaid } from '../../src/utils/extraContractPayments.js';

const reglements = (...statuts) => statuts.map((status) => ({ status }));

describe('Contrat payé, déduit du pointage', () => {
  it('payé quand chaque règlement est en main, remis ou reçu', () => {
    expect(isPaid(reglements('RECEIVED'))).toBe(true);
    expect(isPaid(reglements('REMITTED'))).toBe(true);
    expect(isPaid(reglements('RECEIVED', 'REMITTED'))).toBe(true);
    expect(isPaid(reglements('REMITTED', 'REMITTED'))).toBe(true);
  });

  it.each(['EXPECTED', 'FAILED', 'RETURNED'])('en attente dès qu\'un règlement est %s', (status) => {
    expect(isPaid(reglements(status))).toBe(false);
    expect(isPaid(reglements('REMITTED', status))).toBe(false);
    expect(isPaid(reglements(status, 'RECEIVED'))).toBe(false);
  });

  it('en attente sans aucun règlement', () => {
    expect(isPaid([])).toBe(false);
  });
});
