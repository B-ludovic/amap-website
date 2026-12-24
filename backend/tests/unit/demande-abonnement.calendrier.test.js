/* Le serveur applique le calendrier des adhésions : il refuse une formule
   fermée, écrit sur la demande la période, les paniers et la grille du jour
   d'envoi, et publie les formules ouvertes avec leur prix. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base, GRILLES } = vi.hoisted(() => ({
  base: { comptes: [], demandes: [], fermetures: [], filtres: [] },
  // Triées la plus récente d'abord ; la grille 2027 est votée d'avance.
  GRILLES: [
    { id: 'grille-2027', smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: new Date('2026-12-31T23:00:00Z') },
    { id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') },
  ],
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    user: {
      findUnique: async () => ({ id: 'adherente-0001', firstName: 'Camille', lastName: 'RENARD', email: 'camille@example.org', phone: '' }),
      update: async ({ data }) => {
        base.comptes.push(data);
        return data;
      },
    },
    amapClosure: {
      findMany: async ({ where }) => {
        base.filtres.push(where);
        return base.fermetures;
      },
    },
    pricingGrid: { findMany: async () => [...GRILLES] },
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
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

const { submitRequest, getCalendar } = await import('../../src/controllers/subscription-requests.controller.js');

const deposer = (type) => appeler(submitRequest, {
  body: { type, basketSize: 'SMALL', pricingType: 'NORMAL', paymentType: '1', paymentMethod: 'CHEQUE', street: '1 rue des Lilas', postalCode: '92140', city: 'Clamart' },
  user: { id: 'adherente-0001' },
});

const fermeture = (debut, fin) => ({ startDate: new Date(debut), endDate: new Date(fin) });

const iso = (date) => new Date(date).toISOString();

const aLaDate = (instant) => vi.setSystemTime(new Date(instant));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  base.comptes = [];
  base.demandes = [];
  base.fermetures = [];
  base.filtres = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Envoi d\'une demande', () => {
  it('en décembre, écrit une adhésion annuelle pour l\'année suivante', async () => {
    aLaDate('2026-12-03T10:00:00Z');

    const { statut } = await deposer('ANNUAL');

    expect(statut).toBe(201);
    expect(base.demandes).toHaveLength(1);
    expect(iso(base.demandes[0].contractStart)).toBe('2026-12-31T23:00:00.000Z');
    expect(iso(base.demandes[0].contractEnd)).toBe('2027-12-31T22:59:59.999Z');
    expect(base.demandes[0].deliveredWeeks).toBe(49);
  });

  it.each([
    ['en décembre, celle du 1er janvier votée d\'avance', '2026-12-03T10:00:00Z', 'grille-2027'],
    ['en novembre, celle de l\'année en cours', '2026-11-03T10:00:00Z', 'grille-origine'],
  ])('écrit la grille du premier jour du contrat : %s', async (_cas, envoi, grille) => {
    aLaDate(envoi);

    await deposer('ANNUAL');

    expect(base.demandes[0].pricingGridId).toBe(grille);
  });

  it('en cours d\'année, écrit le prorata, fermetures déclarées déduites', async () => {
    aLaDate('2027-03-10T10:00:00Z');
    base.fermetures = [fermeture('2027-08-02', '2027-08-22')];

    await deposer('ANNUAL');

    expect(iso(base.demandes[0].contractStart)).toBe('2027-03-16T23:00:00.000Z');
    expect(base.demandes[0].deliveredWeeks).toBe(39);
    expect(base.filtres).toEqual([{ endDate: { gte: new Date('2027-03-10T00:00:00Z') } }]);
  });

  it('en septembre, écrit une Découverte d\'octobre à décembre', async () => {
    aLaDate('2027-09-15T10:00:00Z');

    const { statut } = await deposer('DISCOVERY');

    expect(statut).toBe(201);
    expect(iso(base.demandes[0].contractStart)).toBe('2027-09-30T22:00:00.000Z');
    expect(base.demandes[0].deliveredWeeks).toBe(12);
  });

  it('hors septembre, refuse la Découverte sans rien écrire', async () => {
    aLaDate('2026-12-03T10:00:00Z');

    const { statut, message } = await deposer('DISCOVERY');

    expect(statut).toBe(409);
    expect(message).toBe('L\'abonnement Découverte se demande du 1er au 30 septembre. Prochaine ouverture : le 1er septembre 2027.');
    expect(base.demandes).toEqual([]);
    expect(base.comptes).toEqual([]);
  });

  it('refuse un prorata sans plus aucune distribution, et renvoie au 1er décembre', async () => {
    aLaDate('2026-11-28T10:00:00Z');
    base.fermetures = [fermeture('2026-12-01', '2026-12-31')];

    const { statut, message } = await deposer('ANNUAL');

    expect(statut).toBe(409);
    expect(message).toBe('Plus aucune distribution n\'est prévue d\'ici la fin de l\'année. Les adhésions pour l\'année prochaine ouvrent le 1er décembre 2026.');
    expect(base.demandes).toEqual([]);
  });
});

describe('Calendrier public', () => {
  it('en décembre, publie l\'annuel de l\'année suivante au prix de janvier, et la Découverte fermée', async () => {
    aLaDate('2026-12-03T10:00:00Z');

    const { statut, corps } = await appeler(getCalendar);
    const { ANNUAL, DISCOVERY } = corps.data.offers;

    expect(statut).toBe(200);
    expect(ANNUAL).toMatchObject({ open: true, mode: 'FULL', deliveredWeeks: 49 });
    expect(ANNUAL.pricing.SMALL).toMatchObject({ weeks: 49, weeklyPrice: 21, price: 1029, priceSolidarity: 205.8 });
    expect(ANNUAL.pricing.LARGE.price).toBe(1568);
    expect(ANNUAL.pricing.SMALL.installments['4'].amounts).toEqual([257, 257, 257, 258]);
    expect(DISCOVERY).toEqual({ type: 'DISCOVERY', open: false, opensAt: new Date('2027-08-31T22:00:00.000Z') });
  });

  it('en septembre, publie le prorata de l\'annuel et la Découverte', async () => {
    aLaDate('2027-09-15T10:00:00Z');

    const { corps } = await appeler(getCalendar);
    const { ANNUAL, DISCOVERY } = corps.data.offers;

    expect(ANNUAL).toMatchObject({ open: true, mode: 'PRORATA', deliveredWeeks: 15 });
    expect(ANNUAL.pricing.SMALL.price).toBe(21 * 15);
    expect(DISCOVERY).toMatchObject({ open: true, mode: 'FULL', deliveredWeeks: 12 });
    expect(DISCOVERY.pricing.SMALL.price).toBe(21 * 12);
  });
});
