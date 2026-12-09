/* « Bio » est réservé aux produits certifiés : la FAQ n'affirme pas que tous les
   producteurs le sont, ni à l'écran ni dans les données lues par les moteurs. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../src/${chemin}`, import.meta.url)), 'utf8');

const REPONSE = "Pas forcément. Certains de nos producteurs partenaires sont certifiés Agriculture Biologique, d'autres sont en conversion ou ne sont pas certifiés. Sur la page « Nos producteurs », un badge signale les fermes certifiées ou en conversion.";

describe('FAQ et agriculture biologique', () => {
  it.each(['app/faq/page.js', 'app/faq/layout.js'])('%s ne dit plus que tous les producteurs sont bio', (chemin) => {
    const source = lire(chemin);

    expect(source).toContain(REPONSE);
    expect(source).not.toMatch(/tous nos producteurs partenaires pratiquent|sans pesticides/i);
  });
});
