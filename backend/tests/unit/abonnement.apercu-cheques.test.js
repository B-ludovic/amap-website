/* L'aperçu de la remise annonce les chèques que la remise écrira : découpés
   depuis le prix du contrat, quelle que soit la grille du jour. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({
  base: { contrat: null, montantsEcrits: [] },
}));

vi.mock('../../src/services/email.service.js', () => ({
  default: { sendSubscriptionConfirmation: async () => ({ success: true }) },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

// L'aperçu ne doit lire aucune grille : toute lecture fait échouer le test.
vi.mock('../../src/services/pricingGrid.service.js', () => ({
  findGridInForce: async () => { throw new Error('Grille lue'); },
}));

const tx = {
  payment: {
    create: async ({ data }) => {
      base.montantsEcrits.push(data.amount);
      return { id: `paiement-${base.montantsEcrits.length}`, ...data };
    },
    aggregate: async () => ({ _sum: { amount: base.contrat.price } }),
  },
  subscription: {
    update: async ({ data }) => ({ ...base.contrat, ...data }),
    findUnique: async () => ({ ...base.contrat }),
  },
};

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    $transaction: async (fn) => fn(tx),
    subscription: { findUnique: async () => ({ ...base.contrat }) },
    weeklyPickup: { count: async () => 0 },
  },
}));

const { getSubscriptionById, recordChequesReceived } = await import('../../src/controllers/subscriptions.controller.js');

const contrat = (price, pricingType = 'NORMAL') => ({
  id: 'contrat-0001',
  subscriptionNumber: 'AMAP-2026-0142',
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType,
  status: 'ACTIVE',
  price,
  paidAmount: 0,
  startDate: new Date('2026-01-07T12:00:00Z'),
  endDate: new Date('2027-01-07T12:00:00Z'),
  payments: [],
});

const apercu = async () => {
  const { statut, corps } = await appeler(getSubscriptionById, { params: { id: 'contrat-0001' } });
  expect(statut).toBe(200);
  return corps.data.installments;
};

beforeEach(() => {
  base.montantsEcrits = [];
});

describe('Aperçu des chèques sur la fiche d\'un contrat', () => {
  it('découpe le prix signé sur l\'ancienne grille, sans lire celle du jour', async () => {
    base.contrat = contrat(931);

    const installments = await apercu();

    expect(installments['1'].text).toBe('1 chèque de 931,00 €');
    expect(installments['4'].text).toBe('3 chèques de 233,00 € et 1 chèque de 232,00 €');
  });

  it('découpe la part solidaire', async () => {
    base.contrat = contrat(186.2, 'SOLIDARITY');

    const installments = await apercu();

    expect(installments['4'].text).toBe('3 chèques de 47,00 € et 1 chèque de 45,20 €');
  });

  it('découpe un prix ajusté à la main', async () => {
    base.contrat = contrat(500.5);

    const installments = await apercu();

    expect(installments['2'].text).toBe('2 chèques de 250,25 €');
  });

  it.each([
    [931, '1'], [931, '2'], [931, '4'],
    [186.2, '4'], [500.5, '4'], [1460.2, '4'],
  ])('annonce pour %s € en %s chèque(s) les montants que la remise écrit', async (price, paymentType) => {
    base.contrat = contrat(price);
    const annonce = (await apercu())[paymentType].amounts;

    const { statut } = await appeler(recordChequesReceived, {
      params: { id: 'contrat-0001' },
      body: { paymentType },
      user: { id: 'admin-0001' },
    });

    expect(statut).toBe(201);
    expect(base.montantsEcrits).toEqual(annonce);
  });
});
