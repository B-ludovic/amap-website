/* Avis épicerie à J-30 : la livraison avec ses produits, le 1er règlement selon
   son état à la livraison où il tombe, puis le 2e règlement à sa date. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage, tracesDe } from '../helpers/boiteDEnvoi.js';
import { commandeEpicerie } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const LIVRAISON = new Date('2027-06-01T22:00:00.000Z');
const lignes = [
  { family: 'Confitures', label: 'Confiture de test', quantity: 2, unitPriceCents: 450 },
  { family: null, label: 'Miel de test', quantity: 1, unitPriceCents: 1230 },
];
const premier = (status) => ({ id: 'r1', amountCents: 7400, status });
const second = { id: 'r2', amountCents: 7330, status: 'EXPECTED', dueDate: new Date('2027-07-14T22:00:00.000Z') };

const avisLivraison = ({ paymentMethod = 'CHEQUE', reglement = null, deuxieme = null } = {}) =>
  emails.sendExtraContractDeliveryNotice({
    order: { ...commandeEpicerie, paymentMethod },
    date: LIVRAISON,
    lignes,
    premier: reglement,
    second: deuxieme,
    ref: 'avis-1',
  });

const texte = () => dernierMessage().html.split('<div class="content">')[1].replace(/\s+/g, ' ');

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  viderBoite();
  viderRegistre();
});

describe('L\'avis de livraison', () => {
  it('annonce la livraison, son contrat et ses produits', async () => {
    await avisLivraison();
    const { subject } = dernierMessage();

    expect(subject).toBe('Contrat épicerie : votre livraison du 2 juin 2027');
    expect(texte()).toContain('La prochaine livraison de votre contrat n° EPI-2027-001 (Épicerie 2027) a lieu le <strong>2 juin 2027</strong>.');
    expect(texte()).toMatch(/Confiture de test<\/td> <td[^>]*>2 × 4,50\s?€<\/td> <td[^>]*><strong>9,00\s?€<\/strong>/);
    expect(texte()).toMatch(/Total de la livraison<\/strong><\/td><td[^>]*><strong>21,30\s?€/);
    expect(texte()).toContain('Si vous ne pouvez pas venir ce jour-là, faites-la récupérer par la personne de votre choix et prévenez-nous à');
    expect(texte()).toContain('Voir mon contrat');
    expect(texte()).toContain('parce qu\'une livraison de votre contrat épicerie approche');
  });

  it('se tait sur le règlement à une livraison qui n\'en porte pas', async () => {
    await avisLivraison();

    expect(texte()).not.toMatch(/chèque|virement|À remettre/);
  });

  it('demande les 2 chèques pas encore remis, avec leurs encaissements', async () => {
    await avisLivraison({ reglement: premier('EXPECTED'), deuxieme: second });

    expect(texte()).toMatch(/À remettre au plus tard à cette livraison, si ce n'est déjà fait\s?: vos 2 chèques à l'ordre de «\s?Ferme du test\s?», 74,00\s?€ encaissé à cette livraison et 73,30\s?€ encaissé le 15 juillet 2027\./);
  });

  it('demande le chèque unique pas encore remis', async () => {
    await avisLivraison({ reglement: premier('EXPECTED') });

    expect(texte()).toMatch(/À remettre au plus tard à cette livraison, si ce n'est déjà fait\s?: votre chèque de 74,00\s?€ à l'ordre de «\s?Ferme du test\s?», encaissé à cette livraison\./);
  });

  it.each(['RECEIVED', 'REMITTED'])('annonce l\'encaissement d\'un chèque déjà remis (%s)', async (status) => {
    await avisLivraison({ reglement: premier(status), deuxieme: second });

    expect(texte()).toMatch(/Votre chèque de 74,00\s?€ sera encaissé par la ferme à cette livraison\./);
    expect(texte()).not.toContain('À remettre');
  });

  it('attend le virement, avec son libellé', async () => {
    await avisLivraison({ paymentMethod: 'TRANSFER', reglement: premier('EXPECTED'), deuxieme: second });

    expect(texte()).toMatch(/Votre virement de 74,00\s?€ est attendu sur le compte de «\s?Ferme du test\s?» pour cette livraison\. Libellé à indiquer\s?: <strong>EPI-2027-001<\/strong>\. Si vous l'avez programmé, vous n'avez rien à faire\./);
    expect(texte()).not.toContain('à l\'ordre de');
  });

  it.each([
    ['CHEQUE', 'FAILED'],
    ['CHEQUE', 'RETURNED'],
    ['TRANSFER', 'RECEIVED'],
    ['TRANSFER', 'FAILED'],
    ['TRANSFER', 'RETURNED'],
  ])('se tait sur un règlement réglé ou sorti du circuit (%s, %s)', async (paymentMethod, status) => {
    await avisLivraison({ paymentMethod, reglement: premier(status), deuxieme: second });

    expect(texte()).not.toMatch(/74,00|À remettre|Libellé/);
  });

  it('trace l\'envoi sous la ligne qui le garde, que relit le job des drapeaux orphelins', async () => {
    await avisLivraison();

    expect(tracesDe('EXTRA_CONTRACT_DELIVERY_NOTICE').map((trace) => [trace.ref, trace.status])).toEqual([['avis-1', 'SENT']]);
  });

  it('annonce une livraison déplacée avec l\'ancienne et la nouvelle date, et ce qui y est commandé', async () => {
    await emails.sendExtraContractDeliveryNotice({
      order: commandeEpicerie,
      date: LIVRAISON,
      ancienneDate: new Date('2027-05-25T22:00:00.000Z'),
      lignes,
      ref: 'avis-1',
    });

    expect(dernierMessage().subject).toBe('Contrat épicerie : livraison déplacée au 2 juin 2027');
    expect(texte()).toContain('La livraison du 26 mai 2027 de votre contrat n° EPI-2027-001 (Épicerie 2027) est déplacée au <strong>2 juin 2027</strong>. Ce que vous y aviez commandé suit.');
    expect(texte()).not.toContain('La prochaine livraison');
    expect(texte()).toContain('Confiture de test');
    expect(texte()).toContain('parce qu\'une livraison de votre contrat épicerie a changé de date');
  });
});

describe('L\'avis du 2e règlement', () => {
  it('annonce l\'encaissement du 2e chèque, à sa date', async () => {
    await emails.sendExtraContractPaymentNotice({ order: commandeEpicerie, payment: second });
    const { subject } = dernierMessage();

    expect(subject).toMatch(/^Votre chèque de 73,30\s?€ sera encaissé le 15 juillet 2027$/);
    expect(texte()).toContain('Le 2e chèque de votre contrat épicerie sera encaissé par la ferme le <strong>15 juillet 2027</strong>.');
    expect(texte()).toContain('2e chèque sur 2, contrat n° EPI-2027-001.');
    expect(texte()).toContain('Merci de vérifier que votre compte est approvisionné à cette date. Un chèque rejeté oblige la ferme à nous le signaler, et nous à vous recontacter.');
    expect(texte()).not.toContain('Libellé');
    expect(texte()).toContain('parce qu\'un règlement de votre contrat épicerie arrive à échéance');
    expect(tracesDe('EXTRA_CONTRACT_PAYMENT_NOTICE').map((trace) => trace.ref)).toEqual(['r2']);
  });

  it('attend le 2e virement, sur le compte et avec le libellé', async () => {
    await emails.sendExtraContractPaymentNotice({ order: { ...commandeEpicerie, paymentMethod: 'TRANSFER' }, payment: second });
    const { subject } = dernierMessage();

    expect(subject).toMatch(/^Votre virement de 73,30\s?€ est attendu le 15 juillet 2027$/);
    expect(texte()).toMatch(/Le 2e virement de votre contrat épicerie est attendu sur le compte de «\s?Ferme du test\s?» le <strong>15 juillet 2027<\/strong>\./);
    expect(texte()).toContain('2e virement sur 2, contrat n° EPI-2027-001.');
    expect(texte()).toContain('Libellé à indiquer : <strong>EPI-2027-001</strong>. Si vous avez programmé ce virement, vous n\'avez rien à faire.');
    expect(texte()).not.toContain('approvisionné');
  });
});
