/* L'export CSV des abonnements : la liste suit les filtres de l'écran sans sa
   pagination, la fiche sort un seul contrat, et chaque export est journalisé. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base, journal } = vi.hoisted(() => ({
  base: { contrats: [], findMany: [] },
  journal: [],
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscription: {
      findMany: async (args) => { base.findMany.push(args); return base.contrats; },
      findUnique: async ({ where }) => base.contrats.find((c) => c.id === where.id) ?? null,
      count: async () => base.contrats.length,
    },
  },
}));
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({
  logAudit: async (_req, action, severity, target, details) => { journal.push({ action, severity, target, details }); },
}));

const { exportSubscription, exportSubscriptions, getAllSubscriptions } = await import('../../src/controllers/subscriptions.controller.js');

const CONTRAT = {
  id: 'contrat-1',
  subscriptionNumber: 'SUB-2026-007',
  type: 'ANNUAL',
  basketSize: 'LARGE',
  pricingType: 'SOLIDARITY',
  status: 'ACTIVE',
  startDate: new Date('2025-12-31T23:00:00.000Z'),
  endDate: new Date('2026-12-31T22:59:59.999Z'),
  price: 612.5,
  paidAmount: 306.25,
  deliveredWeeks: 49,
  user: { firstName: 'Awa', lastName: 'Diallo', email: 'awa@example.org', phone: '+33612345678' },
  pickupLocation: { name: 'Saint-François-de-Sales' },
  _count: { pickups: 9, payments: 2 },
};

const lignes = (csv) => csv.replace(/^﻿/, '').split('\r\n')
  .map((ligne) => ligne.slice(1, -1).split('";"'));

beforeEach(() => {
  base.contrats = [CONTRAT];
  base.findMany = [];
  journal.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Export CSV d\'un abonnement', () => {
  it('sort le contrat et son règlement, dates à Paris et montants à la française', async () => {
    const { corps, entetes } = await appeler(exportSubscription, { params: { id: 'contrat-1' } });

    expect(corps.startsWith('﻿')).toBe(true);
    expect(entetes['Content-Type']).toBe('text/csv; charset=utf-8');
    expect(entetes['Content-Disposition']).toBe('attachment; filename="abonnement_SUB-2026-007.csv"');

    const [entete, ligne, ...reste] = lignes(corps);
    expect(reste).toEqual([]);
    expect(Object.fromEntries(entete.map((colonne, i) => [colonne, ligne[i]]))).toEqual({
      'N° abonnement': 'SUB-2026-007',
      'Nom': 'Diallo',
      'Prénom': 'Awa',
      'Email': 'awa@example.org',
      'Téléphone': '\'+33612345678',
      'Type': 'Annuel',
      'Panier': 'Grand',
      'Tarif': 'Solidaire',
      'Début': '01/01/2026',
      'Fin': '31/12/2026',
      'Statut': 'Actif',
      'Point de retrait': 'Saint-François-de-Sales',
      'Prix (€)': '612,50',
      'Réglé (€)': '306,25',
      'Reste dû (€)': '306,25',
      'Règlements': '2',
      'Retraits restants': '40',
    });
  });

  it('journalise l\'export sur le contrat', async () => {
    await appeler(exportSubscription, { params: { id: 'contrat-1' } });

    expect(journal).toEqual([{
      action: 'EXPORT_SUBSCRIPTIONS',
      severity: 'IMPORTANT',
      target: { type: 'SUBSCRIPTION', id: 'contrat-1', label: 'SUB-2026-007' },
      details: { count: 1 },
    }]);
  });

  it('répond 404 sur un contrat inconnu, sans rien journaliser', async () => {
    const { statut, corps } = await appeler(exportSubscription, { params: { id: 'inconnu' } });

    expect(statut).toBe(404);
    expect(corps).toBeNull();
    expect(journal).toEqual([]);
  });
});

describe('Export CSV de la liste des abonnements', () => {
  const filtres = { status: 'ACTIVE', type: 'ANNUAL', search: ' diallo ' };

  it('reprend les filtres de la liste, sans sa pagination', async () => {
    await appeler(getAllSubscriptions, { query: { ...filtres, page: '3', limit: '20' } });
    await appeler(exportSubscriptions, { query: { ...filtres, page: '3', limit: '20' } });

    const [liste, exportListe] = base.findMany;
    expect(exportListe.where).toEqual(liste.where);
    expect(exportListe.skip).toBeUndefined();
    expect(exportListe.take).toBeUndefined();
  });

  it('nomme le fichier du jour à Paris et journalise le nombre de contrats et les filtres', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T23:30:00Z'));

    const { corps, entetes } = await appeler(exportSubscriptions, { query: filtres });

    expect(entetes['Content-Disposition']).toBe('attachment; filename="abonnements_2026-12-04.csv"');
    expect(lignes(corps)).toHaveLength(2);
    expect(journal).toEqual([{
      action: 'EXPORT_SUBSCRIPTIONS',
      severity: 'IMPORTANT',
      target: { type: 'SUBSCRIPTION', label: 'Liste des abonnements' },
      details: { count: 1, filters: { ...filtres, pricingType: undefined } },
    }]);
  });

  it('sort l\'en-tête seul quand aucun contrat ne correspond', async () => {
    base.contrats = [];

    const { corps } = await appeler(exportSubscriptions, { query: {} });

    expect(lignes(corps)).toHaveLength(1);
  });
});
