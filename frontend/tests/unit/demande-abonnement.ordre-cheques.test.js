/* Le contrat légumes de la cliente met les chèques à l'ordre de la ferme :
   aucune page ne doit les mettre à l'ordre de l'association. */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const racine = fileURLToPath(new URL('../../src/', import.meta.url));
const sources = readdirSync(racine, { recursive: true })
  .filter((chemin) => chemin.endsWith('.js'))
  .map((chemin) => [chemin, readFileSync(join(racine, chemin), 'utf8')]);

describe('Ordre des chèques', () => {
  it('le formulaire de demande désigne la ferme', () => {
    const [, page] = sources.find(([chemin]) => chemin === join('app', 'demande-abonnement', 'page.js'));

    expect(page).toContain('à l’ordre de «&nbsp;Les Trois Parcelles&nbsp;»');
  });

  it('aucune page ne met les chèques à l\'ordre de l\'association', () => {
    const fautives = sources
      .filter(([, source]) => /ordre d.{0,20}Aux P['’]tits Pois/.test(source))
      .map(([chemin]) => chemin);

    expect(fautives).toEqual([]);
  });
});
