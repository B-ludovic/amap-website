/* Les règlements d'une commande épicerie acceptée, montrés à l'adhérent sur la
   carte de /compte et sur la page du contrat : la phrase des légumes, au jour près. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { memberPayments } from '../../src/lib/extraContractOrder.js';
import { extraContractsView } from '../../src/lib/extraContracts.js';
import { euroCents } from '../../src/lib/extraContractSeasons.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

const JUIN = '2027-06-02T12:00:00.000Z';
const JUILLET = '2027-07-15T12:00:00.000Z';

const commande = (paymentMethod, payments, champs = {}) => ({
  id: 'c1',
  number: 'EPI-2027-001',
  status: 'ACCEPTED',
  paymentMethod,
  paymentCount: payments.length,
  totalCents: 14730,
  createdAt: '2026-12-08T10:00:00.000Z',
  season: { id: 's1', label: 'Contrat épicerie 2027', chequePayee: 'Ferme du test' },
  lines: [],
  payments: payments.map(([status, dueDate, amountCents], rang) => ({ id: `r${rang + 1}`, status, dueDate, amountCents })),
  ...champs,
});

const phrases = (order) => memberPayments(order).rows.map((row) => row.phrase);

describe('Les règlements dits à l\'adhérent', () => {
  it('par chèque : chaque état a sa phrase, à la date d\'encaissement', () => {
    expect(phrases(commande('CHEQUE', [
      ['EXPECTED', JUIN, 7400],
      ['RECEIVED', JUIN, 7400],
      ['REMITTED', JUILLET, 7330],
      ['FAILED', JUIN, 7400],
      ['RETURNED', JUIN, 7400],
    ]))).toEqual([
      'à remettre à votre première livraison, encaissement le 2 juin 2027',
      'encaissement par la ferme le 2 juin 2027',
      'remis à la ferme, encaissement le 15 juillet 2027',
      'rejeté par la banque — contactez-nous',
      'rendu',
    ]);
  });

  it('par virement : chaque état a sa phrase, à la date attendue', () => {
    expect(phrases(commande('TRANSFER', [
      ['EXPECTED', JUIN, 7400],
      ['RECEIVED', JUILLET, 7330],
      ['FAILED', JUIN, 7400],
      ['RETURNED', JUIN, 7400],
    ]))).toEqual([
      'virement attendu le 2 juin 2027',
      'virement du 15 juillet 2027, reçu par la ferme',
      'virement manquant — contactez-nous',
      'annulé',
    ]);
  });

  it('chèques : leur titre, leurs montants, sans libellé', () => {
    expect(memberPayments(commande('CHEQUE', [['EXPECTED', JUIN, 7400], ['EXPECTED', JUILLET, 7330]]))).toEqual({
      title: 'Vos chèques',
      rows: [
        { id: 'r1', amount: euroCents(7400), phrase: 'à remettre à votre première livraison, encaissement le 2 juin 2027' },
        { id: 'r2', amount: euroCents(7330), phrase: 'à remettre à votre première livraison, encaissement le 15 juillet 2027' },
      ],
      reference: null,
    });
  });

  it('virements : leur titre et le numéro du contrat comme libellé', () => {
    expect(memberPayments(commande('TRANSFER', [['EXPECTED', JUIN, 14730]]))).toMatchObject({
      title: 'Vos virements',
      reference: 'EPI-2027-001',
    });
  });

  it('se tait pour une commande sans règlement, acceptée avant leur suivi', () => {
    expect(memberPayments(commande('CHEQUE', []))).toBeNull();
    expect(memberPayments(commande('CHEQUE', [], { payments: undefined }))).toBeNull();
    expect(memberPayments(null)).toBeNull();
  });
});

describe('La carte de /compte', () => {
  const vue = (myOrder) => extraContractsView([
    { slug: 'epicerie', label: 'Contrat épicerie', contactRequired: false, myRequest: null, myOrder },
  ], 'contact@auxptitspois.test').items[0];

  it('porte les règlements d\'une commande acceptée', () => {
    const acceptee = commande('TRANSFER', [['EXPECTED', JUIN, 14730]]);
    expect(vue(acceptee).order.payments).toEqual(memberPayments(acceptee));
  });

  it('n\'en porte aucun pour une commande sans règlement ; une commande d\'avant la signature n\'a pas de résumé', () => {
    expect(vue(commande('CHEQUE', [['EXPECTED', JUIN, 14730]], { status: 'PENDING' }))).not.toHaveProperty('order');
    expect(vue(commande('CHEQUE', [])).order).not.toHaveProperty('payments');
  });
});

describe('Les écrans', () => {
  it('la liste : le titre, une ligne par règlement, le libellé des virements', () => {
    const liste = lire('src/components/account/ExtraPaymentsList.js');
    expect(liste).toContain('<div className="account-cheques account-cheques--extra">');
    expect(lire('src/styles/public/compte.css')).toContain('.account-cheques--extra { margin: 18px 0 0; }');
    expect(liste).toContain('<div className="account-label">{payments.title}</div>');
    expect(liste).toContain('<span className="account-cheques-amount">{row.amount}</span> <span className="account-cheques-state">{row.phrase}</span>');
    expect(liste).toContain('Libellé à indiquer sur chaque virement : <strong>{payments.reference}</strong>.');
  });

  it('la carte la montre sous la ligne du contrat', () => {
    expect(lire('src/components/account/ExtraContractsCard.js')).toContain(
      '<p className="account-extra-order">{item.order.summary}</p>} {item.order?.payments && <ExtraPaymentsList payments={item.order.payments} />}',
    );
  });

  it('la page du contrat accepté la montre avant le détail, avec les styles de /compte', () => {
    const page = lire('src/app/compte/contrats/[slug]/page.js');
    expect(page).toContain('écrivez à l’AMAP</a>. </p> <ExtraPaymentsList payments={memberPayments(order)} /> <div className="extra-order-recap">');
    expect(page).toContain("import '../../../../styles/public/compte.css';");
  });
});
