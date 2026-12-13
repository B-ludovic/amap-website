/* Le tableau de bord voit le panier de la prochaine distribution, publié ou
   non, et le garde toute la journée de la distribution, comme l'émargement. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { paniers: [], requetes: [] } }));

vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/reauth.service.js', () => ({ confirmPassword: async () => {} }));
vi.mock('../../src/services/shiftRelease.service.js', () => ({
  announceWithdrawal: async () => {},
  releaseUpcomingShifts: async () => {},
}));

vi.mock('../../src/config/database.js', () => {
  const modele = () => ({
    count: async () => 0,
    aggregate: async () => ({ _sum: {} }),
    findMany: async () => [],
    findFirst: async () => null,
  });
  return {
    prisma: new Proxy({}, {
      get: (_cible, nom) => {
        if (nom !== 'weeklyBasket') return modele();
        return {
          findFirst: async (requete) => {
            base.requetes.push(requete);
            const { where, select, orderBy } = requete;
            const retenus = base.paniers
              .filter((p) => where.isPublished === undefined || p.isPublished === where.isPublished)
              .filter((p) => p.distributionDate >= where.distributionDate.gte)
              .sort((a, b) => (orderBy.distributionDate === 'asc' ? a.distributionDate - b.distributionDate : b.distributionDate - a.distributionDate));
            if (!retenus.length) return null;
            return Object.fromEntries(Object.keys(select).map((cle) => [cle, retenus[0][cle]]));
          },
        };
      },
    }),
  };
});

const { getStats } = await import('../../src/controllers/admin.controller.js');

const panier = (id, jour, isPublished) => ({
  id,
  distributionDate: new Date(`${jour}T12:00:00Z`),
  weekNumber: 47,
  year: 2026,
  isPublished,
  notes: 'Pensez aux sacs',
});

const lireA = async (instant) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
  try {
    return (await appeler(getStats, {})).corps.data.nextDistribution;
  } finally {
    vi.useRealTimers();
  }
};

beforeEach(() => {
  base.paniers = [];
  base.requetes = [];
});

describe('La prochaine distribution du tableau de bord', () => {
  it('prend le brouillon de la semaine, et dit qu\'il n\'est pas publié', async () => {
    base.paniers = [panier('brouillon-18', '2026-11-18', false)];

    expect(await lireA('2026-11-16T09:00:00Z')).toMatchObject({ id: 'brouillon-18', weekNumber: 47, isPublished: false });
  });

  it('dit qu\'un panier publié l\'est', async () => {
    base.paniers = [panier('panier-18', '2026-11-18', true)];

    expect(await lireA('2026-11-16T09:00:00Z')).toMatchObject({ id: 'panier-18', isPublished: true });
  });

  it('prend la plus proche distribution, pas une plus lointaine publiée', async () => {
    base.paniers = [panier('panier-25', '2026-11-25', true), panier('brouillon-18', '2026-11-18', false)];

    expect((await lireA('2026-11-16T09:00:00Z')).id).toBe('brouillon-18');
  });

  it('garde le panier du mercredi jusqu\'au soir de la distribution', async () => {
    base.paniers = [panier('brouillon-18', '2026-11-18', false), panier('panier-11', '2026-11-11', true)];

    expect((await lireA('2026-11-18T19:30:00Z')).id).toBe('brouillon-18');
  });

  it('ne rend rien quand aucune distribution n\'est prévue', async () => {
    base.paniers = [panier('panier-11', '2026-11-11', true)];

    expect(await lireA('2026-11-16T09:00:00Z')).toBeNull();
  });

  it('ne lit du panier que ce dont l\'écran a besoin', async () => {
    base.paniers = [panier('brouillon-18', '2026-11-18', false)];

    await lireA('2026-11-16T09:00:00Z');

    expect(Object.keys(base.requetes[0].select).sort()).toEqual(['distributionDate', 'id', 'isPublished', 'weekNumber', 'year']);
  });
});
