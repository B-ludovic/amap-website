/* La liste et le détail des demandes annoncent le prix de la grille lue à
   l'envoi, pour les paniers fixés à l'envoi : des prix programmés ensuite ne
   changent plus une demande déjà envoyée. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { DEMANDES, lectures } = vi.hoisted(() => {
  const grille2027 = { id: 'grille-2027', smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: new Date('2026-12-31T23:00:00Z') };
  const origine = { id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') };
  const debut2027 = new Date('2026-12-31T23:00:00Z');

  return {
    lectures: [],
    DEMANDES: [
      { id: 'renouvellement-decembre', status: 'PENDING', contractStart: debut2027, deliveredWeeks: 49, pricingGrid: grille2027 },
      // Envoyée avant que les prix 2027 soient programmés : même période, ancienne grille.
      { id: 'renouvellement-avant-le-vote', status: 'PENDING', contractStart: debut2027, deliveredWeeks: 49, pricingGrid: origine },
      { id: 'prorata-mars', status: 'PENDING', contractStart: new Date('2027-03-09T23:00:00Z'), deliveredWeeks: 43, pricingGrid: grille2027 },
      { id: 'demande-approuvee', status: 'APPROVED', contractStart: new Date('2026-11-10T10:00:00Z'), deliveredWeeks: 49, pricingGrid: origine },
    ].map((demande) => ({ type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'NORMAL', ...demande })),
  };
});

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscription: { findMany: async () => [] },
    subscriptionRequest: {
      findMany: async (requete) => {
        lectures.push(requete);
        return [...DEMANDES];
      },
      count: async () => DEMANDES.length,
      findUnique: async (requete) => {
        lectures.push(requete);
        return DEMANDES.find((demande) => demande.id === requete.where.id) ?? null;
      },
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
  'renouvellement-decembre': 21 * 49,
  'renouvellement-avant-le-vote': 19 * 49,
  'prorata-mars': 21 * 43,
  'demande-approuvee': 19 * 49,
};

describe('Prix affiché pour une demande d\'abonnement', () => {
  it('la liste prend la grille de chaque demande, approuvée ou non', async () => {
    lectures.length = 0;
    const { statut, corps } = await appeler(getAllRequests, { query: {} });

    expect(statut).toBe(200);
    expect(lectures[0]).toMatchObject({ include: { pricingGrid: true } });
    expect(Object.fromEntries(corps.data.requests.map((demande) => [demande.id, demande.price]))).toEqual(ATTENDU);
    expect(corps.data.requests.some((demande) => 'pricingGrid' in demande)).toBe(false);
  });

  it.each(Object.entries(ATTENDU))('le détail de %s annonce %s €', async (id, prix) => {
    lectures.length = 0;
    const { statut, corps } = await appeler(getRequestById, { params: { id } });

    expect(statut).toBe(200);
    expect(lectures[0]).toMatchObject({ include: { pricingGrid: true } });
    expect(corps.data.price).toBe(prix);
  });

  it('annonce aussi les deux tarifs, entre lesquels l\'administration choisit', async () => {
    const { corps } = await appeler(getRequestById, { params: { id: 'renouvellement-decembre' } });

    expect(corps.data.prices).toEqual({ NORMAL: 1029, SOLIDARITY: 205.8 });
  });
});
