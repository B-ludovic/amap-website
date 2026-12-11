/* Le formulaire de demande n'invite pas à écrire une donnée de santé, la
   suppression du compte ne promet pas une résiliation qu'elle ne fait pas, et
   les CGU ne la promettent pas libre pendant un contrat, où le site la refuse. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../src/app/${chemin}`, import.meta.url), 'utf8');

describe('Textes sur les données personnelles', () => {
  it('le message de la demande d\'abonnement ne suggère pas d\'allergies', () => {
    expect(lire('demande-abonnement/page.js')).not.toMatch(/allerg/i);
  });

  it('la suppression du compte n\'annonce pas la résiliation du contrat', () => {
    const texte = lire('compte/page.js').replace(/\s+/g, ' ');

    expect(texte).toContain('Action irréversible. Vos données seront supprimées, sauf la preuve de vos contrats, gardée cinq ans.');
    expect(texte).not.toContain('Toutes vos données seront supprimées');
    expect(texte).not.toMatch(/résilié et toutes vos/);
  });

  describe('les CGU renvoient vers l\'équipe pendant un contrat en cours', () => {
    const cgu = lire('cgu/page.js').replace(/\s+/g, ' ').replace(/&apos;/g, '\'');

    it('à l\'article 8', () => {
      expect(cgu).toContain(
        'L\'utilisateur peut supprimer son compte depuis son profil, sauf pendant un contrat en cours : '
        + 'abonnement aux paniers de légumes en attente de règlement ou en cours, ou commande d\'un autre '
        + 'contrat acceptée dont une livraison reste à venir. La demande passe alors par l\'équipe, qui '
        + 'règle la fin du contrat avec le producteur. La suppression met fin'
      );
    });

    it('à l\'article 9', () => {
      expect(cgu).toContain(
        'peut, dans ce délai, supprimer son compte selon les conditions de l\'article 8, sans que cela'
      );
      expect(cgu).not.toContain('peut supprimer son compte dans ce délai');
    });
  });
});
