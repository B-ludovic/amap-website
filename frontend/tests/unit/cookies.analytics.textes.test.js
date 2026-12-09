/* Google Analytics pose un identifiant et reçoit l'adresse IP : les textes ne
   parlent plus de mesure « anonymisée » et nomment Google LLC et les États-Unis. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (chemin) =>
  readFileSync(fileURLToPath(new URL(`../../src/${chemin}`, import.meta.url)), 'utf8').replace(/\s+/g, ' ');

describe('Textes de la mesure d\'audience', () => {
  it.each(['components/ConsentBanner.js', 'app/cookies/page.js', 'app/cookies/layout.js'])(
    '%s ne parle plus de mesure anonymisée',
    (chemin) => {
      expect(lire(chemin)).not.toMatch(/anonym/i);
    }
  );

  it('le bandeau nomme Google LLC, l\'identifiant, l\'adresse IP et les États-Unis', () => {
    expect(lire('components/ConsentBanner.js')).toContain(
      'Google LLC reçoit alors un identifiant aléatoire et votre adresse IP, et peut traiter ces données aux États-Unis.'
    );
  });

  it('la page cookies redit le destinataire et décrit le cookie _ga', () => {
    const page = lire('app/cookies/page.js');

    expect(page).toContain('Google Analytics, mesure d&apos;audience par Google LLC, qui peut traiter les données aux États-Unis. Optionnels.');
    expect(page).toContain('Identifiant aléatoire qui distingue les visiteurs, sans lien avec votre compte');
  });
});
