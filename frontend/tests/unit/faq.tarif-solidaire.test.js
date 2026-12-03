/* Les bénéficiaires du tarif solidaire sont adressés par le Secours Catholique :
   la FAQ n'en parle pas, ni à l'écran ni dans les données lues par les moteurs. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../src/${chemin}`, import.meta.url)), 'utf8');

describe('FAQ et tarif solidaire', () => {
  it.each(['app/faq/page.js', 'app/faq/layout.js'])('%s ne mentionne pas le tarif solidaire', (chemin) => {
    expect(lire(chemin)).not.toMatch(/solidari|Secours Catholique/i);
  });
});
