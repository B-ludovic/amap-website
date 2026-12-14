/* Le lien d'une ferme se lit par son adresse, sans « www. » ni barre finale,
   et ne part qu'en http(s), même si la base en contenait un autre. */

import { describe, it, expect } from 'vitest';
import { producerWebsite } from '../../src/lib/producers.js';

describe('Lien vers le site ou le réseau d\'une ferme', () => {
  it('se lit par son adresse : site comme réseau', () => {
    expect(producerWebsite({ website: 'https://www.lestroisparcelles.fr/' }))
      .toEqual({ href: 'https://www.lestroisparcelles.fr/', label: 'lestroisparcelles.fr' });
    expect(producerWebsite({ website: 'https://www.instagram.com/ferme.exemple/' }).label)
      .toBe('instagram.com/ferme.exemple');
  });

  it('ne s\'affiche pas vide, illisible ou hors http(s)', () => {
    for (const website of [null, '', 'www.ferme.fr', 'javascript:alert(1)', 'ftp://ferme.fr']) {
      expect(producerWebsite({ website })).toBeNull();
    }
  });
});
