/* La pause des contrats est retirée : le serveur ne compte plus les contrats en
   pause, et l'export CSV n'écrit plus « En pause ». */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { contrats: [], comptes: [] } }));

vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));
vi.mock('../../src/services/reauth.service.js', () => ({ confirmPassword: async () => {} }));
vi.mock('../../src/services/shiftRelease.service.js', () => ({
  announceWithdrawal: async () => {},
  releaseUpcomingShifts: async () => {},
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: new Proxy({}, {
    get: (_cible, modele) => ({
      count: async (requete) => { base.comptes.push({ modele, where: requete?.where }); return 0; },
      aggregate: async () => ({ _sum: {} }),
      groupBy: async () => [],
      findMany: async () => (modele === 'subscription' ? base.contrats : []),
      findFirst: async () => null,
    }),
  }),
}));

const { getStats } = await import('../../src/controllers/admin.controller.js');
const { getSubscriptionStats, exportSubscriptions } = await import('../../src/controllers/subscriptions.controller.js');

const contrat = (status) => ({
  subscriptionNumber: `SUB-2026-${status}`,
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
  status,
  startDate: new Date('2025-12-31T23:00:00.000Z'),
  endDate: new Date('2026-12-31T22:59:59.999Z'),
  price: 400,
  paidAmount: 400,
  deliveredWeeks: 49,
  user: { firstName: 'Awa', lastName: 'Diallo', email: 'awa@example.org', phone: null },
  pickupLocation: { name: 'Saint-François-de-Sales' },
  _count: { pickups: 0, payments: 1 },
});

const statuts = (csv) => {
  const [entete, ...lignes] = csv.replace(/^﻿/, '').split('\r\n').map((l) => l.slice(1, -1).split('";"'));
  const colonne = entete.indexOf('Statut');
  return lignes.map((l) => l[colonne]);
};

const compteEnPause = () => base.comptes.filter(({ where }) => where?.status === 'PAUSED');

beforeEach(() => {
  base.contrats = [];
  base.comptes = [];
});

describe('Plus de pause dans les compteurs', () => {
  it('le tableau de bord ne compte plus les contrats en pause', async () => {
    const { stats } = (await appeler(getStats, {})).corps.data;

    expect(stats).not.toHaveProperty('pausedSubscriptions');
    expect(compteEnPause()).toEqual([]);
  });

  it('les statistiques d\'abonnements non plus', async () => {
    const data = (await appeler(getSubscriptionStats, {})).corps.data;

    expect(data).not.toHaveProperty('paused');
    expect(compteEnPause()).toEqual([]);
  });
});

describe('Plus de pause dans l\'export CSV', () => {
  it('n\'écrit plus « En pause » : un ancien contrat en pause sort sous son code', async () => {
    base.contrats = [contrat('ACTIVE'), contrat('PAUSED')];

    const { corps } = await appeler(exportSubscriptions, { query: {} });

    expect(statuts(corps)).toEqual(['Actif', 'PAUSED']);
  });
});
