/* Les pilules de filtre de l'admin sont aussi larges que leur contenu. Sans
   plafond ni retour à la ligne, cinq pilules dépassaient un téléphone de 140 px
   et les dernières sortaient de l'écran. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('../../src/styles/admin/kit.css', import.meta.url));

const regle = readFileSync(KIT, 'utf8').match(/^\.admin-pills\s*\{([^}]*)\}/m)?.[1] ?? '';
const valeur = (propriete) => regle.match(new RegExp(`(?:^|;|\\s)${propriete}\\s*:\\s*([^;]+);`))?.[1].trim();

describe('Les pilules de filtre de l\'admin', () => {
  it('ne dépassent jamais la largeur de leur conteneur', () => {
    expect(valeur('max-width')).toBe('100%');
  });

  it('passent à la ligne quand elles n\'y tiennent pas', () => {
    expect(valeur('flex-wrap')).toBe('wrap');
  });
});
