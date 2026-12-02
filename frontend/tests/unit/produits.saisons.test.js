import { describe, it, expect } from 'vitest';
import { groupBySeason } from '../../src/lib/productSeasons.js';

const noms = (groupes) => groupes.map((g) => [g.season, g.products.map((p) => p.name)]);

const PRODUITS = [
  { name: 'Laitue', seasons: ['SPRING', 'SUMMER', 'AUTUMN'] },
  { name: 'Poireau', seasons: ['AUTUMN', 'WINTER'] },
  { name: 'Tomate', seasons: ['SUMMER'] },
];

describe('Les produits de la ferme se rangent par saison', () => {
  it('ouvre sur la saison en cours, puis suit le calendrier', () => {
    expect(groupBySeason(PRODUITS, 'WINTER').map((g) => g.season)).toEqual(['WINTER', 'SPRING', 'SUMMER', 'AUTUMN']);
  });

  it('place chaque produit une seule fois, dans la saison en cours ou la prochaine où il revient', () => {
    expect(noms(groupBySeason(PRODUITS, 'WINTER'))).toEqual([
      ['WINTER', ['Poireau']],
      ['SPRING', ['Laitue']],
      ['SUMMER', ['Tomate']],
      ['AUTUMN', []],
    ]);
    expect(noms(groupBySeason(PRODUITS, 'SUMMER'))).toEqual([
      ['SUMMER', ['Laitue', 'Tomate']],
      ['AUTUMN', ['Poireau']],
      ['WINTER', []],
      ['SPRING', []],
    ]);
  });

  it('range à part un produit sans saison, au lieu de le perdre', () => {
    const groupes = groupBySeason([...PRODUITS, { name: 'Miel', seasons: [] }], 'WINTER');

    expect(groupes.at(-1)).toEqual({ season: null, products: [{ name: 'Miel', seasons: [] }] });
  });
});
