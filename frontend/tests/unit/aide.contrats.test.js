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

  it('le contrat imprimé décrit la ferme', () => {
    expect(aide).toContain('Il imprime la ferme du contrat telle que sa fiche la décrit : rue et ville, exploitant·e, SIRET, et la mention bio qui suit sa certification.');
  });
});

describe('Aide : de la demande au contrat signé', () => {
  it('la demande remplace l’intérêt, pour tous, saison ouverte ou non', () => {
    expect(aide).toContain('Pour remplir un contrat, l’adhérent en fait d’abord la demande depuis son espace, que la saison soit ouverte ou non : chaque demande allume la pastille du menu et part par email à la boîte de l’AMAP.');
    expect(aide).toContain('Traiter une demande : la mettre à l’étude, l’accepter ou la refuser, et écrire une note interne.');
    expect(aide).toContain('L’accord vaut pour une seule saison : celle qui est ouverte quand vous acceptez, sinon la prochaine à ouvrir ; dans ce cas, l’adhérent reçoit un email quand vous l’ouvrez, avec sa prochaine livraison et le lien vers son formulaire.');
    expect(aide).toContain('l’équipe peut la refuser.');
    expect(aide).not.toMatch(/intérêt|intéressé|« Contacté »|Archiver veut dire|l’équipe peut l’archiver/);
  });

  it('la signature valide le contrat, sans acceptation de l’équipe', () => {
    expect(aide).toContain('La signature valide le contrat, sans geste de votre part');
    expect(aide).toContain('Un contrat garde le prix du jour de sa signature');
    expect(aide).toContain('leur prix du jour de la signature, daté du jour de la signature.');
    expect(aide).not.toMatch(/commandes? acceptées?|L’accepter lui donne|La refuser le prévient|ne s’accepte plus/);
  });

  it('un contrat signé se lit, sans note interne à écrire', () => {
    expect(aide).toContain('Lire les contrats d’une saison, validés à la signature de l’adhérent.');
    expect(aide).not.toContain('validés à la signature de l’adhérent, et écrire une note interne');
  });

  it('dit le « payé », la correction et l’annulation', () => {
    expect(aide).toContain('Un contrat est payé quand chacun de ses règlements est en main ou remis à la ferme (chèque), ou reçu (virement)');
    expect(aide).toContain('Renvoyer un contrat en correction, avec votre mot de passe,');
    expect(aide).toContain('Annuler un contrat validé ou en correction, avec votre mot de passe.');
    expect(aide).toContain('Le récapitulatif ne compte que les contrats validés, chacun à son prix : ni ceux en correction, ni ceux annulés.');
  });
});

describe('Aide : carte Producteurs', () => {
  it('cite les champs des contrats, ce que la page publique en montre, et la mention bio sans ses variantes', () => {
    expect(aide).toContain('et, pour les contrats, la rue, l’exploitant·e et le SIRET. La rue et le SIRET ne paraissent jamais sur la page publique ; l’exploitant·e, seulement pour la ferme principale.');
    expect(aide).toContain('La certification décide aussi de la mention bio imprimée sur les autres contrats.');
    expect(aide).not.toMatch(/en conversion bio|certifiés BIO/);
  });

  it('laisse la fiche à l’équipe, même pour une ferme qui a un compte producteur', () => {
    expect(aide).toContain('tenir eux-mêmes les produits et les absences d’une ferme, depuis l’espace producteur ; la fiche de la ferme reste à l’équipe.');
    expect(aide).toContain('Tenir la fiche de chaque ferme, téléphone compris, même quand elle a un compte producteur : la ferme la lit dans son espace sans pouvoir la modifier');
    expect(aide).not.toMatch(/règle elle-même|tenir eux-mêmes la fiche/);
  });
});
