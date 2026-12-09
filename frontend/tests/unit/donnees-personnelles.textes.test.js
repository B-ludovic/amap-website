/* Le formulaire de demande n'invite pas à écrire une donnée de santé, et la
   suppression du compte ne promet pas une résiliation qu'elle ne fait pas. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../src/app/${chemin}`, import.meta.url), 'utf8');

describe('Textes sur les données personnelles', () => {
  it('le message de la demande d\'abonnement ne suggère pas d\'allergies', () => {
    expect(lire('demande-abonnement/page.js')).not.toMatch(/allerg/i);
  });

  it('la suppression du compte n\'annonce pas la résiliation du contrat', () => {
    const texte = lire('compte/page.js').replace(/\s+/g, ' ');

    expect(texte).toContain('Action irréversible. Toutes vos données seront supprimées.');
    expect(texte).not.toMatch(/résilié et toutes vos/);
  });
});
