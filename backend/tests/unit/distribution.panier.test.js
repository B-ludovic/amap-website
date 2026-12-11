/* Le panier sur lequel on émarge : celui de la prochaine distribution, publié
   ou non, et le panier du jour reste le bon toute sa journée. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { paniers: [], requetes: [] } }));

vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    weeklyBasket: {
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
    },
  },
}));

const { getDistributionBasket } = await import('../../src/controllers/distribution.controller.js');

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
    return (await appeler(getDistributionBasket, {})).corps.data;
  } finally {
    vi.useRealTimers();
  }
};

beforeEach(() => {
  base.paniers = [];
  base.requetes = [];
});

describe('Le panier de la distribution', () => {
  it('prend le brouillon de la semaine, non publié', async () => {
    base.paniers = [panier('brouillon-18', '2026-11-18', false)];

    const data = await lireA('2026-11-16T09:00:00Z');

    expect(data).toMatchObject({ id: 'brouillon-18', isPublished: false });
  });

  it('prend la plus proche distribution à venir, pas une plus lointaine', async () => {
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

  it('ne rend que ce dont l\'écran a besoin', async () => {
    base.paniers = [panier('brouillon-18', '2026-11-18', false)];

    await lireA('2026-11-16T09:00:00Z');

    expect(Object.keys(base.requetes[0].select).sort()).toEqual(['distributionDate', 'id', 'isPublished', 'weekNumber', 'year']);
  });
});
