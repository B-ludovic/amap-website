/* Les deux derniers paniers distribués, montrés pour l'exemple sur la page
   publique : jamais le panier courant, jamais un brouillon. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { etat } = vi.hoisted(() => ({ etat: { paniers: [], requete: null } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    weeklyBasket: {
      findMany: async (requete) => {
        etat.requete = requete;
        const { where, orderBy, take } = requete;
        return etat.paniers
          .filter(panier => panier.isPublished === where.isPublished)
          .filter(panier => panier.distributionDate < where.distributionDate.lt)
          .sort((a, b) => (orderBy.distributionDate === 'asc'
            ? a.distributionDate - b.distributionDate
            : b.distributionDate - a.distributionDate))
          .slice(0, take);
      },
    },
  },
}));

const { getPreviousWeeklyBaskets } = await import('../../src/controllers/weekly-baskets.controller.js');

function panier(id, jour, { isPublished = true, items } = {}) {
  return {
    id,
    // Novembre 2026, à midi UTC comme le job ; le 32 tombe le mercredi 2 décembre.
    distributionDate: new Date(Date.UTC(2026, 10, jour, 12)),
    isPublished,
    items: items ?? [
      { id: `${id}-carotte`, basketSizes: ['SMALL', 'LARGE'], product: { name: 'Carotte' } },
      { id: `${id}-courge`, basketSizes: ['LARGE'], product: { name: 'Courge' } },
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  // Mercredi 25 novembre 2026, 16h30 UTC : la distribution du jour est en cours.
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 25, 16, 30)));
  etat.requete = null;
  etat.paniers = [
    panier('s45', 4),
    panier('s46', 11),
    panier('s47', 18),
    panier('s48', 25),
    panier('s49', 32),
  ];
});

describe('paniers précédents — page publique', () => {
  it('rend les deux derniers paniers distribués, du plus récent au plus ancien', async () => {
    const res = await appeler(getPreviousWeeklyBaskets, { query: {} });

    expect(res.corps.data.map(p => p.id)).toEqual(['s47', 's46']);
  });

  it('laisse le panier du jour au panier courant', async () => {
    const res = await appeler(getPreviousWeeklyBaskets, { query: {} });

    expect(res.corps.data.map(p => p.id)).not.toContain('s48');
  });

  it('ignore un panier resté en brouillon', async () => {
    etat.paniers.push(panier('brouillon', 21, { isPublished: false }));

    const res = await appeler(getPreviousWeeklyBaskets, { query: {} });

    expect(res.corps.data.map(p => p.id)).toEqual(['s47', 's46']);
  });

  it('ne garde que les produits du format demandé', async () => {
    const res = await appeler(getPreviousWeeklyBaskets, { query: { basketSize: 'SMALL' } });

    expect(res.corps.data[0].items.map(item => item.product.name)).toEqual(['Carotte']);
  });

  it('écarte un panier vide une fois filtré', async () => {
    etat.paniers = [
      panier('s46', 11),
      panier('s47', 18, { items: [{ id: 'courge', basketSizes: ['LARGE'], product: { name: 'Courge' } }] }),
    ];

    const res = await appeler(getPreviousWeeklyBaskets, { query: { basketSize: 'SMALL' } });

    expect(res.corps.data.map(p => p.id)).toEqual(['s46']);
  });

  it('ne demande à la base ni les compteurs d\'envoi ni le mot de la semaine', async () => {
    await appeler(getPreviousWeeklyBaskets, { query: {} });

    expect(etat.requete.include).toBeUndefined();
    expect(Object.keys(etat.requete.select)).toEqual(['id', 'weekNumber', 'year', 'distributionDate', 'items']);
  });

  it('refuse un format de panier inconnu', async () => {
    const res = await appeler(getPreviousWeeklyBaskets, { query: { basketSize: 'XL' } });

    expect(res.statut).toBe(400);
  });

  it('répond par une liste vide quand rien n\'a encore été distribué', async () => {
    etat.paniers = [panier('s48', 25)];

    const res = await appeler(getPreviousWeeklyBaskets, { query: {} });

    expect(res.corps.success).toBe(true);
    expect(res.corps.data).toEqual([]);
  });
});
