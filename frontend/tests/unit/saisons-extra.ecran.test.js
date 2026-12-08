/* Écran admin des saisons œufs et épicerie : le prix saisi en euros part en
   centimes exacts, les produits s'affichent par famille, et monter ou descendre
   un produit envoie l'ordre complet tel qu'affiché. */

import { describe, it, expect } from 'vitest';
import { centsToField, groupByFamily, moveWithinFamily, parseEuros } from '../../src/lib/extraContractSeasons.js';

const produit = (id, family) => ({ id, family, label: id });

// Rang croissant, comme l'API les rend ; « E » est arrivé après les autres familles.
const produits = [
  produit('A', 'Farines'),
  produit('B', 'Farines'),
  produit('C', null),
  produit('D', 'Lentilles'),
  produit('E', 'Farines'),
];

describe('Prix saisi en euros', () => {
  it.each([
    ['3,50', 350],
    ['3.5', 350],
    ['3', 300],
    [' 12,05 ', 1205],
    ['0,07', 7],
  ])('« %s » donne %i centimes', (saisie, centimes) => {
    expect(parseEuros(saisie)).toBe(centimes);
  });

  it.each(['', '3,505', 'abc', '-2', '3,', '1 200'])('refuse « %s »', (saisie) => {
    expect(parseEuros(saisie)).toBeNull();
  });

  it('remplit le champ à partir des centimes', () => {
    expect([centsToField(350), centsToField(7), centsToField(1200)]).toEqual(['3,50', '0,07', '12,00']);
  });
});

describe('Produits par famille', () => {
  it('regroupe une famille dans l\'ordre de son premier produit, sans famille à part', () => {
    expect(groupByFamily(produits).map((g) => [g.family, g.products.map((p) => p.id)])).toEqual([
      ['Farines', ['A', 'B', 'E']],
      [null, ['C']],
      ['Lentilles', ['D']],
    ]);
  });

  it('ne fond pas deux produits sans famille séparés par une autre famille', () => {
    const liste = [produit('X', null), produit('Y', 'Farines'), produit('Z', null)];
    expect(groupByFamily(liste).map((g) => g.products.map((p) => p.id))).toEqual([['X'], ['Y'], ['Z']]);
  });
});

describe('Monter ou descendre un produit', () => {
  it('échange avec son voisin de famille et rend l\'ordre affiché complet', () => {
    expect(moveWithinFamily(produits, 'E', -1)).toEqual(['A', 'E', 'B', 'C', 'D']);
    expect(moveWithinFamily(produits, 'A', 1)).toEqual(['B', 'A', 'E', 'C', 'D']);
  });

  it('ne fait rien au bord de la famille, ni pour un produit inconnu', () => {
    expect(moveWithinFamily(produits, 'A', -1)).toBeNull();
    expect(moveWithinFamily(produits, 'D', 1)).toBeNull();
    expect(moveWithinFamily(produits, 'inconnu', 1)).toBeNull();
  });
});
