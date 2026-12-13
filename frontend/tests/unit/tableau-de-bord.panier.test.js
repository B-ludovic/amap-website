/* La tâche du panier, sur le tableau de bord : elle reste tant que le panier
   de la prochaine distribution est en brouillon, et un clic ouvre son étal. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const tableau = readFileSync(new URL('../../src/app/admin/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');

const tache = tableau.slice(tableau.indexOf("key: 'basket'") - 80, tableau.indexOf("key: 'basket'") + 220);

describe('La tâche du panier sur le tableau de bord', () => {
  it('ne s\'affiche que si le panier à venir n\'est pas publié', () => {
    expect(tache).toContain("nextDistribution && !nextDistribution.isPublished && { key: 'basket',");
  });

  it('mène à l\'étal de ce panier', () => {
    expect(tache).toContain('href: `/admin/panier-hebdomadaire/${nextDistribution.id}`,');
  });
});
