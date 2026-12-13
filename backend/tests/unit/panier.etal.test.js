/* Le rangement de l'étal : les deux saisons voisines de celle du mercredi, trois
   groupes dans chaque ferme, l'ordre alphabétique français, et la saison lue sur
   la date quand le panier n'en porte pas. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { appels } = vi.hoisted(() => ({ appels: { producteurs: [], absences: [] } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    producer: {
      findMany: async (requete) => {
        appels.producteurs.push(requete);
        return [];
      },
    },
  },
}));

vi.mock('../../src/services/producerAbsence.service.js', () => ({
  findAbsentProducerIds: async (date) => {
    appels.absences.push(date);
    return [];
  },
}));

const { neighbourSeasons, stallGroups, shapeStall, getBasketStall } = await import('../../src/services/basketStall.service.js');

const noms = (groupes) => groupes.map((g) => [g.kind, g.products.map((p) => p.name)]);

beforeEach(() => {
  appels.producteurs = [];
  appels.absences = [];
});

describe('Saisons voisines', () => {
  it.each([
    ['WINTER', ['AUTUMN', 'SPRING']],
    ['SPRING', ['WINTER', 'SUMMER']],
    ['SUMMER', ['SPRING', 'AUTUMN']],
    ['AUTUMN', ['SUMMER', 'WINTER']],
  ])('%s touche %j', (saison, voisines) => {
    expect(neighbourSeasons(saison)).toEqual(voisines);
  });
});

describe('Groupes d\'une ferme', () => {
  it('met la saison du mercredi en tête, puis les voisines, puis le reste', () => {
    const produits = [
      { name: 'Tomate', seasons: ['SUMMER'] },
      { name: 'Radis', seasons: ['SPRING'] },
      { name: 'Poireau', seasons: ['WINTER'] },
      { name: 'Carotte', seasons: ['SUMMER', 'WINTER'] },
    ];

    expect(noms(stallGroups(produits, 'WINTER'))).toEqual([
      ['SEASON', ['Carotte', 'Poireau']],
      ['NEIGHBOURS', ['Radis']],
      ['REST', ['Tomate']],
    ]);
  });

  it('range un produit sans saison dans le reste', () => {
    expect(noms(stallGroups([{ name: 'Œufs', seasons: [] }], 'SPRING'))).toEqual([['REST', ['Œufs']]]);
  });

  it('omet un groupe vide', () => {
    expect(noms(stallGroups([{ name: 'Fraise', seasons: ['SPRING'] }], 'SUMMER'))).toEqual([['NEIGHBOURS', ['Fraise']]]);
  });

  it('suit l\'ordre alphabétique français, accents et casse confondus', () => {
    const produits = ['radis', 'Échalote', 'Céleri', 'endive'].map((name) => ({ name, seasons: ['WINTER'] }));

    expect(noms(stallGroups(produits, 'WINTER'))).toEqual([['SEASON', ['Céleri', 'Échalote', 'endive', 'radis']]]);
  });
});

describe('Fermes de l\'étal', () => {
  it('range les fermes par nom et garde une ferme sans produit', () => {
    const fermes = shapeStall([
      { id: 'b', name: 'Verger', products: [{ name: 'Pomme', seasons: ['AUTUMN'] }] },
      { id: 'a', name: 'Écurie', products: [] },
    ], 'AUTUMN');

    expect(fermes).toEqual([
      { id: 'a', name: 'Écurie', groups: [] },
      { id: 'b', name: 'Verger', groups: [{ kind: 'SEASON', products: [{ name: 'Pomme', seasons: ['AUTUMN'] }] }] },
    ]);
  });
});

describe('Saison de l\'étal', () => {
  it('prend celle du panier', async () => {
    const etal = await getBasketStall({ season: 'SPRING', distributionDate: new Date('2026-12-16T12:00:00Z') });

    expect(etal).toMatchObject({ season: 'SPRING', neighbours: ['WINTER', 'SUMMER'] });
  });

  it('la lit sur la date quand le panier n\'en porte pas', async () => {
    const etal = await getBasketStall({ season: null, distributionDate: new Date('2026-12-16T12:00:00Z') });

    expect(etal).toMatchObject({ season: 'WINTER', neighbours: ['AUTUMN', 'SPRING'] });
  });

  it('cherche les absences au jour de la distribution, sans requête de plus quand personne ne manque', async () => {
    const jour = new Date('2026-12-16T12:00:00Z');
    await getBasketStall({ season: 'WINTER', distributionDate: jour });

    expect(appels.absences).toEqual([jour]);
    expect(appels.producteurs).toHaveLength(1);
  });
});
