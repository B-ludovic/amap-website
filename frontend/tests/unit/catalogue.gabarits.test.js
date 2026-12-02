import { describe, it, expect } from 'vitest';
import { findInCatalogue, notYetOwned } from '../../src/lib/catalogue.js';

const CATALOGUE = [
  { name: 'Épinard', seasons: ['SPRING', 'AUTUMN'] },
  { name: 'Pomme', seasons: ['AUTUMN', 'WINTER'] },
  { name: 'Pomme de terre', seasons: ['SUMMER', 'AUTUMN', 'WINTER'] },
];

describe('Le catalogue de l’AMAP préremplit la création d’un produit', () => {
  it('retrouve une culture sans tenir compte de la casse, des accents ni des espaces autour', () => {
    expect(findInCatalogue(CATALOGUE, '  epinard ')?.name).toBe('Épinard');
    expect(findInCatalogue(CATALOGUE, 'POMME DE TERRE')?.name).toBe('Pomme de terre');
  });

  it('ne retient qu’un nom complet, jamais un début de nom', () => {
    expect(findInCatalogue(CATALOGUE, 'Pom')).toBeNull();
    expect(findInCatalogue(CATALOGUE, 'Pomme')?.name).toBe('Pomme');
    expect(findInCatalogue(CATALOGUE, '')).toBeNull();
    expect(findInCatalogue(CATALOGUE, '   ')).toBeNull();
  });

  it('ne propose pas une culture que la ferme a déjà, même écrite autrement', () => {
    const offerts = notYetOwned(CATALOGUE, [{ name: 'Epinard' }, { name: 'Pomme' }]);

    expect(offerts.map((item) => item.name)).toEqual(['Pomme de terre']);
  });
});
