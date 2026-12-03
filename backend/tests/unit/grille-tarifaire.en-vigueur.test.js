/* Une seule règle choisit la grille en vigueur à une date. Sans grille déjà en
   vigueur, le prix est refusé en 400, et la liste admin des grilles reste
   lisible. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { HttpBadRequestError } from '../../src/utils/httpErrors.js';

const { registre } = vi.hoisted(() => ({ registre: { grilles: [], demandes: [] } }));

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));
vi.mock('../../src/services/reauth.service.js', () => ({ confirmPassword: async () => {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    pricingGrid: {
      findMany: async ({ include } = {}) => registre.grilles.map((grille) => ({
        ...grille,
        ...(include?._count && { _count: { subscriptions: 0, subscriptionRequests: 0 } }),
      })),
    },
    user: {
      findUnique: async () => ({ id: 'adherente-0001', firstName: 'Camille', lastName: 'RENARD', email: 'camille@example.org', phone: '' }),
      update: async ({ data }) => data,
    },
    amapClosure: { findMany: async () => [] },
    subscriptionRequest: {
      findFirst: async () => null,
      create: async ({ data }) => {
        registre.demandes.push(data);
        return data;
      },
    },
    $transaction: (operations) => Promise.all(operations),
  },
}));

const { gridAt, latestInForce, findGridInForce } = await import('../../src/services/pricingGrid.service.js');
const { submitRequest } = await import('../../src/controllers/subscription-requests.controller.js');
const { listPricingGrids } = await import('../../src/controllers/pricing-grids.controller.js');

// Minuit à Paris le 1er janvier 2027, en UTC.
const EFFET_2027 = new Date('2026-12-31T23:00:00Z');

const GRILLE_2027 = { id: 'grille-2027', smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: EFFET_2027 };
const ORIGINE = { id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') };
const REGISTRE = [GRILLE_2027, ORIGINE];

beforeEach(() => {
  registre.grilles = [...REGISTRE];
  registre.demandes = [];
});

describe('La grille en vigueur à une date', () => {
  it.each([
    ['avant la nouvelle grille', '2026-12-20T10:00:00Z', 'grille-origine'],
    ['une milliseconde avant minuit, heure de Paris', new Date(EFFET_2027.getTime() - 1), 'grille-origine'],
    ['à minuit pile, heure de Paris', EFFET_2027, 'grille-2027'],
    ['après la nouvelle grille', '2027-03-01T10:00:00Z', 'grille-2027'],
  ])('%s', (_cas, date, attendue) => {
    expect(gridAt(REGISTRE, date).id).toBe(attendue);
  });

  it('refuse en 400 une date antérieure à toutes les grilles', () => {
    const appel = () => gridAt(REGISTRE, '1999-12-31T12:00:00Z');

    expect(appel).toThrow(HttpBadRequestError);
    expect(appel).toThrow('Aucune grille tarifaire n\'est en vigueur au 31 décembre 1999');
  });

  it('refuse en 400 sur un registre vide', () => {
    expect(() => gridAt([], '2027-03-01T10:00:00Z')).toThrow(HttpBadRequestError);
  });

  it('sans refus, rend undefined quand aucune grille n\'est en vigueur', () => {
    expect(latestInForce(REGISTRE, '1999-12-31T12:00:00Z')).toBeUndefined();
  });

  it('lue dans le registre, suit la même règle et le même refus', async () => {
    expect((await findGridInForce('2027-03-01T10:00:00Z')).id).toBe('grille-2027');
    await expect(findGridInForce('1999-12-31T12:00:00Z')).rejects.toThrow(HttpBadRequestError);
  });
});

describe('Une demande dont le contrat commence avant toute grille', () => {
  it('est refusée à l\'envoi en 400, sans rien écrire', async () => {
    registre.grilles = [GRILLE_2027];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-03T10:00:00Z'));

    const { erreur, statut } = await appeler(submitRequest, {
      body: { type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'NORMAL', paymentType: '1', street: '1 rue des Lilas', postalCode: '92140', city: 'Clamart' },
      user: { id: 'adherente-0001' },
    });
    vi.useRealTimers();

    expect(erreur).toBeInstanceOf(HttpBadRequestError);
    expect(statut).toBe(400);
    expect(registre.demandes).toEqual([]);
  });
});

describe('La liste admin des grilles', () => {
  it('sans grille en vigueur, répond quand même, sans grille marquée en cours', async () => {
    registre.grilles = [GRILLE_2027].map((grille) => ({ ...grille, effectiveFrom: new Date('2091-01-01T00:00:00Z') }));

    const { statut, corps } = await appeler(listPricingGrids, {});

    expect(statut).toBe(200);
    expect(corps.data.grids.map((grille) => grille.status)).toEqual(['UPCOMING']);
  });

  it('marque en cours la dernière grille entrée en vigueur', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-02-01T10:00:00Z'));

    const { corps } = await appeler(listPricingGrids, {});
    vi.useRealTimers();

    expect(corps.data.grids.map((grille) => [grille.id, grille.status])).toEqual([
      ['grille-2027', 'CURRENT'],
      ['grille-origine', 'PAST'],
    ]);
  });
});
