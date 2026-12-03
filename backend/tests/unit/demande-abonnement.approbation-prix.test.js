/* Une demande approuvée prend le prix du jour où elle a été faite, celui que le
   formulaire affichait ; le contrat, lui, commence le jour de l'approbation. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { creations } = vi.hoisted(() => ({ creations: [] }));

const DEMANDEE_LE = new Date('2026-12-20T10:00:00Z');

vi.mock('../../src/services/email.service.js', () => ({
  default: { sendSubscriptionConfirmation: async () => ({ success: true }) },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));
vi.mock('../../src/services/pricingGrid.service.js', () => ({ findGridInForce: async () => ({}) }));

vi.mock('../../src/services/subscriptionNumber.service.js', () => ({
  createSubscriptionWithNumber: async (args) => {
    creations.push(args);
    return { id: 'contrat-0001', subscriptionNumber: 'SUB-2027-001', ...args.data };
  },
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscriptionRequest: {
      findUnique: async () => ({
        id: 'demande-0001',
        userId: 'user-0001',
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        paymentType: '4',
        status: 'PENDING',
        createdAt: DEMANDEE_LE,
      }),
      update: async ({ data }) => data,
    },
    user: {
      findUnique: async () => ({
        id: 'user-0001',
        email: 'camille@example.org',
        firstName: 'Camille',
        lastName: 'Martin',
        emailVerified: true,
        deletedAt: null,
      }),
    },
    subscription: { findFirst: async () => null },
    pickupLocation: { findFirst: async () => ({ id: 'point-0001' }) },
  },
}));

const { approveAndCreateSubscription } = await import('../../src/controllers/subscription-requests.controller.js');

beforeEach(() => {
  creations.length = 0;
});

describe('Approbation d\'une demande d\'abonnement', () => {
  it('prend le prix du jour de la demande et commence le jour de l\'approbation', async () => {
    const avant = Date.now();

    const { statut } = await appeler(approveAndCreateSubscription, {
      params: { id: 'demande-0001' },
      body: {},
      user: { id: 'admin-0001' },
    });

    expect(statut).toBe(201);
    expect(creations).toHaveLength(1);
    expect(creations[0].pricedAt).toEqual(DEMANDEE_LE);
    expect(creations[0].data.startDate.getTime()).toBeGreaterThanOrEqual(avant);
  });
});
