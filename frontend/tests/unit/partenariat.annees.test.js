/* Le témoignage de /devenir-producteur compte les années de partenariat avec la
   ferme principale depuis septembre 2022, au jour de la visite, à l'heure de Paris. */

import { describe, it, expect } from 'vitest';
import { MAIN_FARM_PARTNERSHIP_START } from '../../src/constants/association.js';
import { yearsSinceMonth } from '../../src/lib/format.js';
import { partnershipText } from '../../src/lib/partnership.js';

describe('Les années de partenariat', () => {
  it('partent de septembre 2022', () => {
    expect(MAIN_FARM_PARTNERSHIP_START).toEqual({ year: 2022, month: 9 });
  });

  it.each([
    ['le jour de cette demande', '2026-12-17T12:00:00Z', 4],
    ['la veille de l’anniversaire, 23 h 59 à Paris', '2026-08-31T21:59:00Z', 3],
    ['l’anniversaire, minuit à Paris (encore le 31 août en UTC)', '2026-08-31T22:00:00Z', 4],
    ['le premier jour du partenariat', '2022-08-31T22:00:00Z', 0],
    ['la fin de la première année', '2023-08-31T21:59:00Z', 0],
    ['le Nouvel An à Paris (encore le 31 décembre en UTC)', '2026-12-31T23:30:00Z', 4],
  ])('%s', (_cas, instant, attendu) => {
    expect(yearsSinceMonth(MAIN_FARM_PARTNERSHIP_START, instant)).toBe(attendu);
  });
});

describe('Le texte du témoignage', () => {
  it('écrit le surtitre en lettres et la signature en chiffres', () => {
    expect(partnershipText(4)).toEqual({
      eyebrow: 'Notre partenaire, quatre ans plus tard',
      since: 'partenaire depuis 4 ans',
    });
  });

  it('accorde une seule année au singulier', () => {
    expect(partnershipText(1)).toEqual({
      eyebrow: 'Notre partenaire, un an plus tard',
      since: 'partenaire depuis 1 an',
    });
  });

  it('repasse aux chiffres au-delà des nombres écrits en lettres', () => {
    expect(partnershipText(20).eyebrow).toBe('Notre partenaire, 20 ans plus tard');
  });
});
