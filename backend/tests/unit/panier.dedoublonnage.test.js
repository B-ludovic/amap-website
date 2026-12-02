/* Un même produit tenu par plusieurs fermes n'entre qu'une fois dans le panier
   de la semaine, et la ferme qui le fournit change au fil des tirages. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const { etat } = vi.hoisted(() => ({ etat: { produits: [], cree: null } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    weeklyBasket: {
      findUnique: async () => null,
      create: async ({ data }) => {
        etat.cree = data;
        return { id: 'panier-test', ...data, items: [] };
      },
    },
    producerAbsence: { findMany: async () => [] },
    product: {
      findMany: async ({ select }) => etat.produits.map((produit) => Object.fromEntries(
        Object.keys(select).map((cle) => [cle, produit[cle]])
      )),
    },
  },
}));

const { generateWeeklyBasket } = await import('../../src/services/weeklyBasketGenerator.service.js');

const MERCREDI = new Date(Date.UTC(2026, 3, 15, 12));

const produit = (id, name, basketSizes = ['SMALL', 'LARGE']) => ({ id, name, basketSizes });

async function tirer() {
  await generateWeeklyBasket({ distributionDate: MERCREDI, season: 'SPRING' });
  return etat.cree.items.create;
}

const nomDe = (id) => etat.produits.find((p) => p.id === id).name;

beforeEach(() => {
  etat.cree = null;
});

describe('tirage du panier — un produit de plusieurs fermes', () => {
  it('ne met qu\'un radis dans le panier quand trois fermes en ont', async () => {
    etat.produits = [
      produit('radis-a', 'Radis rose'),
      produit('radis-b', 'Radis rose'),
      produit('radis-c', 'Radis rose'),
      produit('epinard-a', 'Épinard'),
    ];

    const lignes = await tirer();

    expect(lignes.map((ligne) => nomDe(ligne.productId)).sort()).toEqual(['Radis rose', 'Épinard']);
  });

  it('confond casse, accents et espaces en trop', async () => {
    etat.produits = [
      produit('epinard-a', 'Épinard'),
      produit('epinard-b', 'epinard'),
      produit('radis-a', 'Radis  Rose '),
      produit('radis-b', 'Radis rose'),
    ];

    expect(await tirer()).toHaveLength(2);
  });

  it('garde deux variétés de noms différents', async () => {
    etat.produits = [produit('radis-rose', 'Radis rose'), produit('radis-noir', 'Radis noir')];

    expect(await tirer()).toHaveLength(2);
  });

  it('ne double pas le produit d\'un format de panier à l\'autre', async () => {
    etat.produits = [produit('radis-a', 'Radis rose'), produit('radis-b', 'Radis rose', ['LARGE'])];

    for (let tour = 0; tour < 50; tour++) {
      expect(await tirer()).toHaveLength(1);
    }
  });

  it('fait tourner la ferme qui fournit', async () => {
    etat.produits = [produit('radis-a', 'Radis rose'), produit('radis-b', 'Radis rose')];
    const fournisseurs = new Set();

    for (let tour = 0; tour < 100; tour++) {
      fournisseurs.add((await tirer())[0].productId);
    }

    expect([...fournisseurs].sort()).toEqual(['radis-a', 'radis-b']);
  });
});
