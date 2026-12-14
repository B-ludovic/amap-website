/* Un produit ajouté à la main sur l'étal s'écrit comme ceux du catalogue :
   première lettre en majuscule, le reste tel que tapé. */

import { describe, it, expect } from 'vitest';
import { normalizeProductName } from '../../src/utils/normalize.js';

describe('normalizeProductName', () => {
  it.each([
    ['radis', 'Radis'],
    ['Radis', 'Radis'],
    ['  pomme   de terre ', 'Pomme de terre'],
    ['champignon de Paris', 'Champignon de Paris'],
    ['RADIS', 'RADIS'],
    ['œufs', 'Œufs'],
    ['échalote', 'Échalote'],
    ['1 botte de persil', '1 botte de persil'],
  ])('« %s » devient « %s »', (saisie, attendu) => {
    expect(normalizeProductName(saisie)).toBe(attendu);
  });

  it('laisse passer l’absence de nom', () => {
    expect(normalizeProductName(null)).toBeNull();
    expect(normalizeProductName(undefined)).toBeUndefined();
    expect(normalizeProductName('   ')).toBe('');
  });
});
