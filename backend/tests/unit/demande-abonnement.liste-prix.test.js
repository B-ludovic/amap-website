/* La liste et le détail des demandes annoncent le prix de la grille en vigueur
   au premier jour du contrat, pour les paniers fixés à l'envoi. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { GRILLES, DEMANDES } = vi.hoisted(() => ({
  // Triées la plus récente d'abord, comme le registre les rend.
  GRILLES: [
    { id: 'grille-2027', smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: new Date('2026-12-31T23:00:00Z') },
    { id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') },
  ],
  DEMANDES: [
    {
      id: 'renouvellement-decembre',
      status: 'PENDING',
      createdAt: new Date('2026-12-20T10:00:00Z'),
      contractStart: new Date('2026-12-31T23:00:00Z'),
      deliveredWeeks: 49,
    },
    {
      id: 'prorata-mars',
      status: 'PENDING',
      createdAt: new Date('2027-03-09T22:30:00Z'),
      contractStart: new Date('2027-03-09T23:00:00Z'),
      deliveredWeeks: 43,
    },
    {
      id: 'demande-approuvee',
      status: 'APPROVED',
      createdAt: new Date('2026-11-10T10:00:00Z'),
      contractStart: new Date('2026-11-10T10:00:00Z'),
      deliveredWeeks: 49,
      processedAt: new Date('2027-01-05T10:00:00Z'),
    },
  ].map((demande) => ({ type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'NORMAL', ...demande })),
}));

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    pricingGrid: { findMany: async () => [...GRILLES] },
    subscriptionRequest: {
      findMany: async () => [...DEMANDES],
      count: async () => DEMANDES.length,
      findUnique: async ({ where }) => DEMANDES.find((demande) => demande.id === where.id) ?? null,
    },
  },
}));

const { getAllRequests, getRequestById } = await import('../../src/controllers/subscription-requests.controller.js');

// Le 1er février 2027, la grille du jour est la nouvelle : 21 €/semaine.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-02-01T10:00:00Z'));
});

afterAll(() => {
  vi.useRealTimers();
});

const ATTENDU = {
  // Envoyée en décembre, au prix de janvier voté d'avance.
  'renouvellement-decembre': 21 * 49,
  'prorata-mars': 21 * 43,
  // Demande antérieure, période remplie par la migration : la grille de son envoi.
  'demande-approuvee': 19 * 49,
};

describe('Prix affiché pour une demande d\'abonnement', () => {
  it('la liste prend la grille du premier jour de chaque contrat, approuvée ou non', async () => {
    const { statut, corps } = await appeler(getAllRequests, { query: {} });

    expect(statut).toBe(200);
    expect(Object.fromEntries(corps.data.requests.map((demande) => [demande.id, demande.price]))).toEqual(ATTENDU);
  });

  it.each(Object.entries(ATTENDU))('le détail de %s annonce %s €', async (id, prix) => {
    const { statut, corps } = await appeler(getRequestById, { params: { id } });

    expect(statut).toBe(200);
    expect(corps.data.price).toBe(prix);
  });
});
