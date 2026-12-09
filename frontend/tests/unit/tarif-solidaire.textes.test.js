/* Les bénéficiaires du tarif solidaire sont envoyés directement par le Secours
   Catholique : aucun texte public ne laisse croire qu'on peut le demander soi-même,
   ni n'annonce de pourcentage. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../${chemin}`, import.meta.url)), 'utf8');

describe('Textes publics du tarif solidaire', () => {
  it('la page d\'inscription ne parle plus du tarif solidaire', () => {
    expect(lire('src/app/auth/register/page.js')).not.toMatch(/solidaire|Secours Catholique|sans dossier/i);
  });

  it('la description du site le rattache au Secours Catholique', () => {
    const layout = lire('src/app/layout.js');

    expect(layout).toContain('Tarif solidaire avec le Secours Catholique.');
    expect(layout).not.toMatch(/accessible à tous/i);
  });

  it('llms.txt dit le circuit, sans chiffre', () => {
    const llms = lire('public/llms.txt');

    expect(llms).toContain('- Tarif solidaire réservé aux personnes orientées par le Secours Catholique');
    expect(llms).not.toMatch(/\d+\s?% du prix/);
  });
});
