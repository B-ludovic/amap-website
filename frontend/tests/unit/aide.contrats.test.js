/* L'Aide décrit chaque contrat comme un objet que l'équipe crée et gère, avec
   sa ferme : plus de contrat épicerie à part, plus de numéro EPI- pour tous. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const aide = readFileSync(new URL('../../src/app/admin/aide/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Aide : carte Contrats', () => {
  it('porte le nom du menu', () => {
    expect(aide).toContain("title: 'Contrats', path: '/admin/contrats',");
    expect(aide).not.toContain("title: 'Œufs et épicerie'");
  });

  it('dit comment créer, montrer, modifier et supprimer un contrat', () => {
    expect(aide).toContain('Créer un contrat : son nom, le type de produits qu’imprime le contrat, le préfixe de ses numéros et sa ferme. Sa page dans l’espace adhérent se tire du nom, affichée sous le champ. Il naît éteint');
    expect(aide).toContain('Un contrat dont une saison est ouverte ne s’éteint pas : fermez-la d’abord.');
    expect(aide).toContain('la ferme dès la première commande, le type de produits et le préfixe dès le premier contrat numéroté. Sa page garde le lien tiré du premier nom, même si le nom change ensuite.');
    expect(aide).not.toMatch(/le lien de sa page, le préfixe|Le lien de la page ne change plus/);
    expect(aide).toContain('Supprimer un contrat qui n’a encore aucune saison.');
  });

  it('la saison prend la ferme du contrat', () => {
    expect(aide).toContain('La saison prend la ferme du contrat, qui doit en avoir une.');
    expect(aide).not.toContain('Créer une saison : la ferme,');
  });

  it('chaque contrat a sa page chez l’adhérent et son propre préfixe', () => {
    expect(aide).toContain('Chaque contrat montré a sa page dans l’espace adhérent, au lien tiré de son nom à la création');
    expect(aide).not.toContain('au lien choisi à sa création');
    expect(aide).toContain('le préfixe du contrat suivi de l’année de la première livraison de la saison (EPI-2027-001 pour l’épicerie)');
    expect(aide).not.toMatch(/Seul le contrat épicerie|une saison œufs ouverte|numéro, EPI- suivi/);
  });

  it('le contrat imprimé décrit la ferme, et l’intérêt ne dimensionne que les contrats neufs', () => {
    expect(aide).toContain('Il imprime la ferme du contrat telle que sa fiche la décrit : rue et ville, exploitant·e, SIRET, et la mention bio qui suit sa certification.');
    expect(aide).toContain('pour un contrat neuf, il aide à mesurer la demande avec la ferme.');
    expect(aide).not.toContain('dimensionner les contrats');
  });
});

describe('Aide : carte Producteurs', () => {
  it('cite les champs des contrats, absents de la fiche publique, et la mention bio sans ses variantes', () => {
    expect(aide).toContain('et, pour les contrats, la rue, l’exploitant·e et le SIRET, qui ne paraissent jamais sur la fiche publique.');
    expect(aide).toContain('La certification décide aussi de la mention bio imprimée sur les autres contrats.');
    expect(aide).not.toMatch(/en conversion bio|certifiés BIO/);
  });
});
