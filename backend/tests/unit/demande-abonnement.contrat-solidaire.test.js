/* Un renouvellement arrive au tarif normal : la liste des demandes dit à
   l'administration que le dernier contrat de l'adhérent était solidaire. */

import { describe, it, expect, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { DEMANDES, CONTRATS } = vi.hoisted(() => {
  const grille = { id: 'grille', smallWeeklyPrice: 21, largeWeeklyPrice: 32 };
  const contrat = (userId, numero, pricingType, startDate, extra = {}) => ({
    userId,
    subscriptionNumber: numero,
    pricingType,
    status: 'ACTIVE',
    requestId: null,
    startDate: new Date(startDate),
    endDate: new Date(new Date(startDate).getTime() + 300 * 86400000),
    ...extra,
  });

  return {
    DEMANDES: [
      { id: 'renouvellement-solidaire', userId: 'solidaire' },
      { id: 'redevenu-normal', userId: 'ancien-solidaire' },
      { id: 'solidaire-resilie', userId: 'resilie' },
      { id: 'approuvee-en-solidaire', userId: 'nouveau', status: 'APPROVED' },
      { id: 'sans-compte', userId: null },
    ].map((demande) => ({
      status: 'PENDING', type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'NORMAL',
      deliveredWeeks: 49, pricingGrid: grille, ...demande,
    })),
    CONTRATS: [
      contrat('solidaire', 'SUB-2026-001', 'SOLIDARITY', '2026-01-06'),
      contrat('ancien-solidaire', 'SUB-2025-002', 'SOLIDARITY', '2025-01-07', { status: 'EXPIRED' }),
      contrat('ancien-solidaire', 'SUB-2026-002', 'NORMAL', '2026-01-06'),
      contrat('resilie', 'SUB-2025-003', 'NORMAL', '2025-01-07', { status: 'EXPIRED' }),
      contrat('resilie', 'SUB-2026-003', 'SOLIDARITY', '2026-01-06', { status: 'CANCELLED' }),
      contrat('nouveau', 'SUB-2027-004', 'SOLIDARITY', '2027-01-05', { requestId: 'approuvee-en-solidaire' }),
    ],
  };
});

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscription: {
      findMany: async ({ where, orderBy }) => {
        expect(orderBy).toEqual({ startDate: 'desc' });
        return CONTRATS
          .filter((c) => where.userId.in.includes(c.userId) && c.status !== where.status.not)
          .sort((a, b) => b.startDate - a.startDate);
      },
    },
    subscriptionRequest: {
      findMany: async () => [...DEMANDES],
      count: async () => DEMANDES.length,
      findUnique: async ({ where }) => DEMANDES.find((demande) => demande.id === where.id) ?? null,
    },
  },
}));

const { getAllRequests, getRequestById } = await import('../../src/controllers/subscription-requests.controller.js');

const parDemande = async () => {
  const { corps } = await appeler(getAllRequests, { query: {} });
  return Object.fromEntries(corps.data.requests.map((demande) => [demande.id, demande.solidarityContract]));
};

describe('Dernier contrat solidaire de l\'adhérent', () => {
  it('signale le renouvellement d\'un adhérent dont le contrat en cours est solidaire', async () => {
    expect((await parDemande())['renouvellement-solidaire']).toEqual({
      subscriptionNumber: 'SUB-2026-001',
      endDate: CONTRATS[0].endDate,
    });
  });

  it.each([
    ['redevenu-normal', 'dont le dernier contrat est revenu au tarif normal'],
    ['solidaire-resilie', 'dont le contrat solidaire a été résilié'],
    ['approuvee-en-solidaire', 'quand le seul contrat solidaire est celui que la demande a créé'],
    ['sans-compte', 'sans compte rattaché'],
  ])('ne signale rien pour %s, %s', async (id) => {
    expect((await parDemande())[id]).toBeNull();
  });

  it('le détail d\'une demande le dit aussi', async () => {
    const { corps } = await appeler(getRequestById, { params: { id: 'renouvellement-solidaire' } });

    expect(corps.data.solidarityContract.subscriptionNumber).toBe('SUB-2026-001');
  });
});
