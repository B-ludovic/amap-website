/* Une demande en ligne part toujours au tarif normal : les bénéficiaires du
   tarif solidaire sont adressés par le Secours Catholique, pas par le formulaire. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { comptes: [], demandes: [] } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    user: {
      findUnique: async () => ({
        id: 'adherente-0001',
        firstName: 'Camille',
        lastName: 'RENARD',
        email: 'camille@example.org',
        phone: '06 12 34 56 78',
        address: null,
      }),
      update: async ({ data }) => {
        base.comptes.push(data);
        return data;
      },
    },
    amapClosure: { findMany: async () => [] },
    pricingGrid: {
      findMany: async () => [{ id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') }],
    },
    subscriptionRequest: {
      findFirst: async () => null,
      create: async ({ data }) => {
        base.demandes.push(data);
        return { id: 'demande-0001', ...data };
      },
    },
    $transaction: (operations) => Promise.all(operations),
  },
}));
vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendSubscriptionRequestConfirmation: async () => ({ success: true }),
    sendSubscriptionRequestNotice: async () => ({ success: true }),
  },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

const { submitRequest } = await import('../../src/controllers/subscription-requests.controller.js');

const demande = {
  type: 'ANNUAL',
  basketSize: 'LARGE',
  paymentType: '1',
  paymentMethod: 'CHEQUE',
  street: '12 rue des fleurs',
  postalCode: '92140',
  city: 'clamart',
};

const deposer = (corps) => appeler(submitRequest, { body: corps, user: { id: 'adherente-0001' } });

beforeEach(() => {
  base.comptes = [];
  base.demandes = [];
});

describe('Le tarif d’une demande en ligne', () => {
  it.each([
    ['sans tarif', {}],
    ['au tarif normal', { pricingType: 'NORMAL' }],
  ])('enregistre au tarif normal une demande envoyée %s', async (_cas, tarif) => {
    const { statut } = await deposer({ ...demande, ...tarif });

    expect(statut).toBe(201);
    expect(base.demandes).toHaveLength(1);
    expect(base.demandes[0].pricingType).toBe('NORMAL');
  });

  it('refuse une demande au tarif solidaire, sans rien écrire', async () => {
    const { statut, message } = await deposer({ ...demande, pricingType: 'SOLIDARITY' });

    expect(statut).toBe(400);
    expect(message).toBe('Type de tarification invalide');
    expect(base.demandes).toEqual([]);
    expect(base.comptes).toEqual([]);
  });
});
