/* Une demande approuvée crée le contrat qu'elle a fixé à son envoi : période,
   paniers, et grille du premier jour. Seul un contrat vivant qui recouvre cette
   période bloque l'approbation. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { creations: [], contrats: [], demande: null } }));

const DEBUT_2027 = new Date('2026-12-31T23:00:00.000Z');
const FIN_2027 = new Date('2027-12-31T22:59:59.999Z');

const RENOUVELLEMENT_2027 = {
  id: 'demande-0001',
  userId: 'user-0001',
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
  paymentType: '4',
  status: 'PENDING',
  createdAt: new Date('2026-12-03T10:00:00Z'),
  contractStart: DEBUT_2027,
  contractEnd: FIN_2027,
  deliveredWeeks: 49,
};

const contrat = (status, startDate, endDate, userId = 'user-0001') => ({
  userId,
  status,
  subscriptionNumber: 'SUB-0000-001',
  startDate: new Date(startDate),
  endDate: new Date(endDate),
});

const CONTRAT_2026 = (status) => contrat(status, '2026-01-06T23:00:00.000Z', '2026-12-31T22:59:59.999Z');
const CONTRAT_2027 = (status) => contrat(status, DEBUT_2027, FIN_2027);

vi.mock('../../src/services/email.service.js', () => ({
  default: { sendSubscriptionConfirmation: async () => ({ success: true }) },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));
vi.mock('../../src/services/pricingGrid.service.js', () => ({ findGridInForce: async () => ({}) }));

vi.mock('../../src/services/subscriptionNumber.service.js', () => ({
  createSubscriptionWithNumber: async (args) => {
    base.creations.push(args);
    return { id: 'contrat-0001', subscriptionNumber: 'SUB-2027-001', ...args.data };
  },
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscriptionRequest: {
      findUnique: async () => base.demande,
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
    subscription: {
      findFirst: async ({ where }) => base.contrats.find((c) => (
        c.userId === where.userId
        && where.status.in.includes(c.status)
        && c.startDate <= where.startDate.lte
        && c.endDate >= where.endDate.gte
      )) ?? null,
    },
    pickupLocation: { findFirst: async () => ({ id: 'point-0001' }) },
  },
}));

const { approveAndCreateSubscription } = await import('../../src/controllers/subscription-requests.controller.js');

const approuver = () => appeler(approveAndCreateSubscription, {
  params: { id: 'demande-0001' },
  body: {},
  user: { id: 'admin-0001' },
});

beforeEach(() => {
  base.creations = [];
  base.contrats = [];
  base.demande = { ...RENOUVELLEMENT_2027 };
});

describe('Contrat créé par l\'approbation', () => {
  it('reprend la période et les paniers de la demande, au prix de son premier jour', async () => {
    const { statut } = await approuver();

    expect(statut).toBe(201);
    expect(base.creations).toHaveLength(1);
    expect(base.creations[0].pricedAt).toEqual(DEBUT_2027);
    expect(base.creations[0].data).toMatchObject({ startDate: DEBUT_2027, endDate: FIN_2027, deliveredWeeks: 49 });
  });

  it('garde le prorata fixé à l\'envoi', async () => {
    base.demande = {
      ...RENOUVELLEMENT_2027,
      contractStart: new Date('2027-03-16T23:00:00.000Z'),
      deliveredWeeks: 39,
    };

    await approuver();

    expect(base.creations[0].data).toMatchObject({
      startDate: new Date('2027-03-16T23:00:00.000Z'),
      endDate: FIN_2027,
      deliveredWeeks: 39,
    });
  });
});

describe('Chevauchement avec un contrat existant', () => {
  it.each(['ACTIVE', 'PAUSED', 'PENDING'])('accepte en décembre le renouvellement d\'un contrat %s de l\'année qui finit', async (status) => {
    base.contrats = [CONTRAT_2026(status)];

    const { statut } = await approuver();

    expect(statut).toBe(201);
    expect(base.creations).toHaveLength(1);
  });

  it.each(['ACTIVE', 'PAUSED', 'PENDING'])('refuse un second contrat sur la même année quand le premier est %s', async (status) => {
    base.contrats = [CONTRAT_2026('ACTIVE'), CONTRAT_2027(status)];

    const { statut, message } = await approuver();

    expect(statut).toBe(409);
    expect(message).toBe('Cet utilisateur a déjà un contrat sur cette période (n° SUB-0000-001, jusqu\'au 31 décembre 2027)');
    expect(base.creations).toEqual([]);
  });

  it('refuse un prorata qui commence avant la fin d\'un contrat en cours', async () => {
    base.contrats = [contrat('ACTIVE', '2027-01-05T23:00:00.000Z', FIN_2027)];
    base.demande = { ...RENOUVELLEMENT_2027, contractStart: new Date('2027-03-16T23:00:00.000Z'), deliveredWeeks: 39 };

    expect((await approuver()).statut).toBe(409);
  });

  it.each(['EXPIRED', 'CANCELLED'])('ignore un contrat %s de la même année', async (status) => {
    base.contrats = [CONTRAT_2027(status)];

    expect((await approuver()).statut).toBe(201);
  });

  it('ignore le contrat d\'un autre adhérent', async () => {
    base.contrats = [contrat('ACTIVE', DEBUT_2027, FIN_2027, 'user-0002')];

    expect((await approuver()).statut).toBe(201);
  });
});
