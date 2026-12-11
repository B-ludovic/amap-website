/* Un compte créé avant la case d'acceptation est arrêté par l'écran des CGU
   sur toute page, sauf celles qui permettent de les lire ; un visiteur ou un
   compte encore en chargement ne l'est jamais. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { needsCguAcceptance } from '../../src/lib/cgu.js';
import { CGU_VERSION } from '../../src/constants/cgu.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8');

describe('Écran d\'acceptation des CGU', () => {
  it.each(['/', '/compte', '/admin', '/espace-producteur/ferme', '/cguxyz'])('arrête un compte sans acceptation sur %s', (page) => {
    expect(needsCguAcceptance({ cguAccepted: false }, page)).toBe(true);
  });

  it.each(['/cgu', '/mentions-legales'])('laisse lire %s', (page) => {
    expect(needsCguAcceptance({ cguAccepted: false }, page)).toBe(false);
  });

  it('n\'arrête ni un visiteur, ni un compte qui a accepté, ni une réponse sans le champ', () => {
    expect(needsCguAcceptance(null, '/compte')).toBe(false);
    expect(needsCguAcceptance({ cguAccepted: true }, '/compte')).toBe(false);
    expect(needsCguAcceptance({}, '/compte')).toBe(false);
  });
});

describe('Version des CGU', () => {
  it('le site et l\'API portent la même', () => {
    expect(lire('../backend/src/config/cgu.js')).toContain(`export const CGU_VERSION = '${CGU_VERSION}';`);
  });

  it('la page des CGU affiche la constante, pas une version écrite en dur', () => {
    const page = lire('src/app/cgu/page.js');

    expect(page.match(/\{CGU_VERSION\}/g)).toHaveLength(2);
    expect(page).not.toMatch(/Version 1\.0|>1\.0</);
  });

  it('l\'en-tête et l\'entrée en vigueur lisent la même date, aucune n\'est écrite en dur', () => {
    const page = lire('src/app/cgu/page.js');

    expect(page.match(/\{CGU_EFFECTIVE_DATE\}/g)).toHaveLength(2);
    expect(page).not.toMatch(/\d{1,2} (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) 20\d\d/);
  });
});

describe('Inscription', () => {
  it('la case accepte les CGU et l\'envoi porte leur version ; la phrase sur les données n\'est plus un consentement', () => {
    const formulaire = lire('src/components/auth/RegisterForm.js').replace(/\s+/g, ' ');

    expect(formulaire).toContain('onSubmit({ ...rest, cguVersion: CGU_VERSION })');
    expect(formulaire).toContain('J&apos;ai lu et j&apos;accepte les{\' \'} <a href="/cgu"');
    expect(formulaire).not.toMatch(/j&apos;accepte que/);
  });
});
