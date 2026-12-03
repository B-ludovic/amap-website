/* La vitrine annonce la saison de l'année civile à Paris, calculée au serveur,
   et n'écrit plus aucune année en dur. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parisYear } from '../../src/lib/format';

describe('Année civile à Paris', () => {
  it.each([
    ['23 h 59 à Paris le 31 décembre', '2026-12-31T22:59:59.999Z', 2026],
    ['minuit à Paris le 1er janvier, encore le 31 décembre en UTC', '2026-12-31T23:00:00Z', 2027],
    ['en été, à l\'heure d\'été', '2027-07-14T21:30:00Z', 2027],
  ])('%s', (_cas, date, attendue) => {
    expect(parisYear(date)).toBe(attendue);
  });

  it('rend null pour une date invalide', () => {
    expect(parisYear('pas une date')).toBeNull();
  });
});

describe('Bandeau de la vitrine des abonnements', () => {
  it('n\'écrit aucune année de saison en dur', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../../src/app/nos-abonnements/SubscriptionsClient.js', import.meta.url)),
      'utf8'
    );

    expect(source).toContain('saison {season}');
    expect(source).not.toMatch(/saison \d{4}/);
  });
});
