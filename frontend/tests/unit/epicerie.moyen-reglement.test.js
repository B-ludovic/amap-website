/* Le règlement d'une commande épicerie se dit selon son moyen : des chèques à
   l'ordre de la ferme, ou des virements sur son compte. La fiche de l'équipe,
   la page du contrat et la carte de /compte partagent la même phrase. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { paymentTerms } from '../../src/lib/extraContractOrder.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('La phrase du règlement', () => {
  it.each([
    [{ paymentMethod: 'CHEQUE', paymentCount: 2 }, '2 chèques à l’ordre de « Les Trois Parcelles »'],
    [{ paymentMethod: 'CHEQUE', paymentCount: 1 }, '1 chèque à l’ordre de « Les Trois Parcelles »'],
    [{ paymentMethod: 'TRANSFER', paymentCount: 2 }, '2 virements sur le compte de « Les Trois Parcelles »'],
    [{ paymentMethod: 'TRANSFER', paymentCount: 1 }, '1 virement sur le compte de « Les Trois Parcelles »'],
  ])('%o', (commande, attendu) => {
    expect(paymentTerms(commande, 'Les Trois Parcelles')).toBe(attendu);
  });
});

describe('Les écrans', () => {
  it('la fiche de l\'équipe dit le moyen sur sa ligne Règlement', () => {
    expect(lire('src/components/admin/ExtraOrderModal.js'))
      .toContain('<span className="admin-field-label">Règlement</span> <div className="admin-fact-value"> {paymentTerms(order, season.chequePayee)} </div>');
  });

  it('la page du contrat accepté dit le moyen à l\'adhérent', () => {
    expect(lire('src/app/compte/contrat-epicerie/page.js'))
      .toContain('c’est votre contrat avec elle, réglé en {paymentTerms(order, order.season.chequePayee)}. Pour la modifier,');
  });

  it('plus aucun écran épicerie n\'écrit des chèques sans regarder le moyen', () => {
    for (const chemin of ['src/components/admin/ExtraOrderModal.js', 'src/app/compte/contrat-epicerie/page.js', 'src/lib/extraContracts.js']) {
      expect(lire(chemin)).not.toMatch(/'chèque', 'chèques'\)\}? à l’ordre/);
    }
  });
});
