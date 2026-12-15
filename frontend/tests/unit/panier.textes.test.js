/* Le site ne tire plus le panier : la cliente le compose sur l'étal à partir
   d'un brouillon préparé le jeudi. Les textes validés le 13/12/2026 le disent
   partout où le tirage était annoncé. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

const liste = lire('src/app/admin/panier-hebdomadaire/page.js');
const etal = lire('src/app/admin/panier-hebdomadaire/[id]/page.js');
const tableau = lire('src/app/admin/page.js');
const aide = lire('src/app/admin/aide/page.js');
const produits = lire('src/app/admin/produits/page.js');
const producteurs = lire('src/app/admin/producteurs/page.js');
const mesProduits = lire('src/app/espace-producteur/produits/page.js');
const mesAbsences = lire('src/app/espace-producteur/absences/page.js');
const readme = lire('../README.md');

const SUPPRESSION = "`Supprimer la semaine ${basket.weekNumber} ? Ses produits et son mot de la semaine seront perdus. Si c'est le panier du mercredi qui vient, le site lui prépare un nouveau brouillon vide dans l'heure.`";

const contient = (source, textes) => {
  for (const texte of textes) expect(source).toContain(texte);
};

describe('Écran du panier', () => {
  it('crée un brouillon au lieu de tirer un panier', () => {
    contient(liste, [
      'Chaque jeudi, le site prépare un brouillon vide pour le mercredi suivant. Ouvrez-le pour composer le panier sur l&apos;étal, puis publiez-le.',
      '> Créer un panier </button>',
      'title="Créer un panier"',
      'Le panier naît vide, en brouillon : vous le composez ensuite sur l&apos;étal. Si cette semaine a déjà un panier, il est gardé tel quel — aucun doublon n&apos;est créé.',
      "{busy ? 'Création…' : 'Créer le panier'}",
      "showSuccess('Panier créé', 'Le brouillon est prêt : ouvrez-le pour le composer.');",
      "plural(basket.items.length, 'produit', 'produits')",
    ]);
  });

  it('dit ce que la suppression fait perdre, sur la liste comme sur l\'étal', () => {
    expect(liste).toContain(SUPPRESSION);
    expect(etal).toContain(SUPPRESSION);
  });

  it('n\'annonce plus aucun tirage', () => {
    for (const source of [liste, etal]) expect(source).not.toMatch(/\b[Tt]irages?\b|\b[Tt]irer\b|\btirés?\b/);
  });
});

describe('Tableau de bord', () => {
  it('demande de composer et publier le panier', () => {
    expect(tableau).toContain('label: `Composer et publier le panier de la semaine ${nextDistribution.weekNumber}`');
  });
});

describe('Aide', () => {
  it('décrit le panier composé sur l\'étal', () => {
    contient(aide, [
      '\'Composer le panier de la semaine sur l’étal : un clic par produit des fermes présentes ce mercredi, rangés en « De saison », « Saisons voisines » et « Le reste ». Une croix marque ce qui est déjà dans le panier, et le survol dit ce que fera le clic.\'',
      '\'Écrire à la main un produit qui n’est pas à l’étal, qui prend une majuscule tout seul, et retirer d’un clic ce qui n’y est plus : ferme absente, produit arrêté ou retiré.\'',
      '\'Publier le panier depuis son étal, en choisissant de prévenir ou non les abonnés par courriel : chacun reçoit la liste de sa formule.\'',
      '\'Dupliquer un panier vers un autre mercredi : ses produits, leurs formules et son mot de la semaine sont recopiés en brouillon.\'',
      '\'Retrouver les paniers des semaines passées, en ne gardant que les publiés ou les brouillons.\'',
      'hint: \'Chaque jeudi, le site prépare un brouillon vide pour le mercredi suivant. Les adhérents ne voient le panier qu’une fois publié. Un panier publié reste modifiable : vos changements se voient tout de suite sur le site, sans nouveau courriel. Supprimé, le panier du mercredi qui vient est remplacé par un brouillon vide dans l’heure.\'',
    ]);
  });

  it('ouvre la distribution sur le panier à venir, même en brouillon', () => {
    expect(aide).toContain('L’écran s’ouvre sur le panier de la prochaine distribution, même s’il n’est pas encore publié : une ligne le signale. L’administration accepte 200 requêtes');
  });

  it('écarte de l\'étal la ferme absente', () => {
    expect(aide).toContain('hint: \'Pendant une absence, les produits de cette ferme ne sont pas proposés sur l’étal du panier. Une fiche à laquelle');
  });

  it('dit qu\'une semaine fermée n\'a pas de panier', () => {
    expect(aide).toContain('hint: \'Une semaine fermée n’a pas de panier : le site n’y prépare pas de brouillon, et refuse d’y créer ou d’y dupliquer un panier.');
  });

  it('n\'annonce plus aucun tirage', () => {
    expect(aide).not.toMatch(/\b[Tt]irages?\b|\b[Tt]irer\b|\b[Tt]ire le panier/);
  });
});

describe('Produits et producteurs', () => {
  it('parlent de l\'étal', () => {
    contient(produits, [
      '\'Sélectionnez au moins une saison : c’est elle qui range le produit sur l’étal du panier.\'',
      '`Supprimer ${product.name} ? Il disparaîtra du catalogue et ne sera plus proposé sur l’étal du panier.`',
      'Sur l&apos;étal du panier, les produits de la saison du mercredi viennent en tête.',
      'Sur l&apos;étal, un clic met le produit dans les formules cochées ici.',
    ]);
    expect(producteurs).toContain('Sur ces périodes, ses produits ne sont pas proposés sur l&apos;étal du panier. Elle reste partenaire et sa fiche reste en ligne.');
  });

  it('l\'espace producteur aussi', () => {
    expect(mesProduits).toContain('Cochez ce que vous produisez. Chaque semaine, l&apos;AMAP compose le panier parmi les produits cochés des fermes présentes.');
    contient(mesAbsences, [
      'Pendant une absence, vos produits ne sont pas proposés pour le panier. Un panier déjà composé ne change pas tout seul : si votre absence touche le mercredi qui vient,',
      '`${periodOf(absence)} : vos produits sont de nouveau proposés pour le panier de ces dates.`',
    ]);
  });

  it('n\'annoncent plus aucun tirage', () => {
    for (const source of [produits, producteurs, mesProduits, mesAbsences]) {
      expect(source).not.toMatch(/\b[Tt]irages?\b|\btirés?\b|au hasard/);
    }
  });
});

describe('README', () => {
  it('décrit le brouillon, l\'étal et la publication par formule', () => {
    contient(readme, [
      '- 🛒 Gestion des paniers hebdomadaires (un brouillon préparé chaque jeudi, composé sur un étal des produits des fermes présentes)',
      'absences des fermes, brouillon et étal du panier',
      '- **Panier hebdomadaire** : composition sur un étal des produits des fermes présentes ce mercredi, rangés par saison, avec un champ libre ; publication avec ou sans courriel, chaque abonné recevant la liste de sa formule (envoi par batch) ; duplication vers un autre mercredi',
      '(ses produits ne sont pas proposés sur l\'étal le temps de l\'absence)',
      '- **Brouillon du panier** : chaque jeudi à 2h (Europe/Paris), un brouillon vide pour la distribution du mercredi suivant, rattrapé les autres jours s\'il manque, sauté si une fermeture couvre la semaine',
      '- **ProducerAbsence** - Absences déclarées d\'une ferme, dont les produits ne sont pas proposés sur l\'étal pendant la période',
    ]);
    expect(readme).not.toMatch(/génération (automatique|du panier|de paniers)|\b[Tt]irages?\b/);
  });
});
