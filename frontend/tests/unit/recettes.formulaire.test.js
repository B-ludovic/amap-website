/* La fiche recette de l'admin recopie le tamis du serveur pour compter en
   direct : la copie est confrontée ici au vrai tamis et au vrai schéma. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as serveur from '../../../backend/src/utils/normalize.js';
import { buildRecipeSchema, RECIPE_LIMITS } from '../../../backend/src/utils/validation.schemas.js';
import {
  counter,
  countWords,
  emptyForm,
  formProblems,
  ingredientKey,
  makeAligner,
  moveLine,
  normalizeRecipeMeasure,
  normalizeRecipeText,
  removeIngredient,
  sameForm,
  toForm,
  toPayload
} from '../../src/lib/recipeForm.js';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../${chemin}`, import.meta.url)), 'utf8');
const recettes = JSON.parse(lire('../backend/tests/fixtures/recettes.json'));

const APOSTROPHE = String.fromCharCode(0x2019);
const ACCENT_GRAVE = String.fromCharCode(0x300);
const ESPACE_INSECABLE = String.fromCharCode(0xa0);

const fiche = (recette) => ({ ...recette, hasPhoto: false });
const messagesDuServeur = (form) => {
  const resultat = buildRecipeSchema().safeParse(toPayload(form));
  return resultat.success ? [] : resultat.error.issues.map((issue) => issue.message);
};
const mots = (n) => Array.from({ length: n }, (_, i) => `mot${i}`).join(' ');

describe('Copie du tamis', () => {
  const textes = [
    ...recettes.flatMap((r) => [
      r.title,
      ...r.steps.map((s) => s.text),
      ...r.extendedIngredients.flatMap((i) => [i.name, i.measure]),
    ]),
    `  l${APOSTROPHE}eau   froide\t`,
    `cre${ACCENT_GRAVE}me${ESPACE_INSECABLE}fraîche`,
    'Œufs  de  ferme',
    '',
    undefined,
  ];

  it('normalise, compte et compare les noms comme le serveur', () => {
    for (const texte of textes) {
      expect(normalizeRecipeText(texte)).toBe(serveur.normalizeRecipeText(texte));
      expect(normalizeRecipeMeasure(texte)).toBe(serveur.normalizeRecipeMeasure(texte));
      expect(countWords(normalizeRecipeText(texte))).toBe(serveur.countWords(serveur.normalizeRecipeText(texte)));
      expect(ingredientKey(texte ?? '')).toBe(serveur.ingredientKey(texte ?? ''));
    }
  });

  it('aligne un nom sur l\'orthographe connue, et laisse un nom inconnu tel quel', () => {
    const aligner = makeAligner(['Œuf', 'Pomme de terre']);
    expect(aligner('oeuf')).toBe('Œuf');
    expect(aligner('POMME  DE TERRE')).toBe('Pomme de terre');
    expect(aligner('Truffe')).toBe('Truffe');
  });
});

describe('Les 100 recettes dans la fiche', () => {
  it('repassent le formulaire et le schéma à l\'identique, sans défaut signalé', () => {
    for (const recette of recettes) {
      const form = toForm(fiche(recette));
      expect(formProblems(form, RECIPE_LIMITS)).toEqual({});

      const resultat = buildRecipeSchema().safeParse(toPayload(form));
      expect(resultat.success).toBe(true);
      expect(resultat.data).toEqual({
        title: recette.title,
        readyInMinutes: recette.readyInMinutes,
        servings: recette.servings,
        category: recette.category,
        area: recette.area,
        extendedIngredients: recette.extendedIngredients,
        steps: recette.steps,
        hasPhoto: false,
      });
    }
  });

  it('ne compte pas pour une modification une fiche relue deux fois, mais voit une ligne déplacée', () => {
    const form = toForm(fiche(recettes[0]));
    expect(sameForm(form, toForm(fiche(recettes[0])))).toBe(true);
    expect(sameForm(form, { ...form, steps: moveLine(form.steps, 0, 1) })).toBe(false);
  });
});

describe('Défauts signalés avant l\'envoi', () => {
  const base = () => toForm(fiche(recettes[0]));
  const avec = (changements) => ({ ...base(), ...changements });
  const ingredientChange = (form, i, champ, valeur) => ({
    ...form,
    ingredients: form.ingredients.map((ligne, j) => (j === i ? { ...ligne, [champ]: valeur } : ligne)),
  });
  const etapeChangee = (form, i, texte) => ({
    ...form,
    steps: form.steps.map((etape, j) => (j === i ? { ...etape, text: texte } : etape)),
  });

  const cas = {
    'titre trop long en mots': avec({ title: mots(13) }),
    'titre trop long en caractères': avec({ title: 'x'.repeat(91) }),
    'étape trop longue': etapeChangee(base(), 1, mots(51)),
    'étape vide': etapeChangee(base(), 0, '   '),
    'nom d\'ingrédient trop long': ingredientChange(base(), 0, 'name', mots(6)),
    'mesure trop longue': ingredientChange(base(), 1, 'measure', mots(5)),
    'mesure vide': ingredientChange(base(), 1, 'measure', ' '),
    'ingrédient en double': ingredientChange(base(), 1, 'name', base().ingredients[0].name.toUpperCase()),
    'durée nulle': avec({ readyInMinutes: '0' }),
    'durée trop longue': avec({ readyInMinutes: '721' }),
    'durée décimale': avec({ readyInMinutes: '2.5' }),
    'trop de parts': avec({ servings: '21' }),
    'deux étapes': avec({ steps: base().steps.slice(0, 2) }),
  };

  it.each(Object.keys(cas))('%s : un seul défaut, dit avec les mots du serveur', (nom) => {
    const defauts = Object.values(formProblems(cas[nom], RECIPE_LIMITS));

    expect(defauts).toHaveLength(1);
    expect(messagesDuServeur(cas[nom])).toContain(defauts[0]);
  });

  it('un seul ingrédient : le nombre d\'ingrédients, comme le serveur', () => {
    const form = base();
    const seul = form.ingredients.slice(1).reduce((f, ligne) => removeIngredient(f, ligne.uid), form);

    expect(Object.values(formProblems(seul, RECIPE_LIMITS))).toEqual(['De 2 à 20 ingrédients']);
    expect(messagesDuServeur(seul)).toContain('De 2 à 20 ingrédients');
  });

  it('nomme le doublon sous son orthographe établie, comme le serveur', () => {
    const form = ingredientChange(ingredientChange(base(), 0, 'name', 'Câpre'), 1, 'name', 'capre');
    const aligner = makeAligner(['Câpre']);

    expect(Object.values(formProblems(form, RECIPE_LIMITS, aligner))).toEqual(['« Câpre » figure deux fois dans les ingrédients']);
  });

  it('une fiche neuve demande chaque champ, la catégorie comprise', () => {
    const defauts = Object.values(formProblems(emptyForm(RECIPE_LIMITS), RECIPE_LIMITS));

    expect(defauts.slice(0, 4)).toEqual(['Titre requis', 'Durée requise', 'Nombre de parts requis', 'Catégorie requise']);
    expect(defauts).toContain('Ingrédient 2 : mesure requise');
    expect(defauts).toContain('Étape 3 : texte requis');
  });
});

describe('Lignes de la fiche', () => {
  const trois = () => {
    const form = toForm(fiche({
      ...recettes[0],
      extendedIngredients: [{ name: 'Ail', measure: '1' }, { name: 'Beurre', measure: '20 g' }, { name: 'Cerfeuil', measure: '4 brins' }],
      steps: [{ text: 'Un.', ingredients: ['Cerfeuil', 'Ail'] }, { text: 'Deux.', ingredients: [] }, { text: 'Trois.', ingredients: [] }],
    }));
    return form;
  };

  it('une étape garde un ingrédient renommé et le cite dans l\'ordre de la liste', () => {
    const form = trois();
    const renomme = { ...form, ingredients: form.ingredients.map((l, i) => (i === 0 ? { ...l, name: 'Ail rose' } : l)) };

    expect(buildRecipeSchema().parse(toPayload(renomme)).steps[0].ingredients).toEqual(['Ail rose', 'Cerfeuil']);
  });

  it('une étape perd un ingrédient retiré de la liste', () => {
    const form = trois();
    const sans = removeIngredient(form, form.ingredients[2].uid);

    expect(toPayload(sans).steps[0].ingredients).toEqual(['Ail']);
    expect(sans.ingredients.map((l) => l.name)).toEqual(['Ail', 'Beurre']);
  });

  it('monte et descend une ligne, sans sortir de la liste', () => {
    expect(moveLine(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveLine(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveLine(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveLine(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('compte les mots du texte normalisé, et passe aux caractères au-delà de leur plafond', () => {
    expect(counter(`  deux${ESPACE_INSECABLE}  mots `, RECIPE_LIMITS.title)).toEqual({ text: '2 / 12 mots', over: false });
    expect(counter(mots(12), RECIPE_LIMITS.title)).toEqual({ text: '12 / 12 mots', over: false });
    expect(counter(mots(13), RECIPE_LIMITS.title)).toEqual({ text: '13 / 12 mots', over: true });
    expect(counter('x'.repeat(90), RECIPE_LIMITS.title)).toEqual({ text: '1 / 12 mots', over: false });
    expect(counter('x'.repeat(91), RECIPE_LIMITS.title)).toEqual({ text: '91 / 90 caractères', over: true });
  });

  it('une fiche neuve porte le minimum de lignes', () => {
    const form = emptyForm(RECIPE_LIMITS);
    expect(form.ingredients).toHaveLength(RECIPE_LIMITS.ingredients.min);
    expect(form.steps).toHaveLength(RECIPE_LIMITS.steps.min);
  });
});

describe('Écran de la fiche', () => {
  const modale = lire('src/components/admin/RecipeModal.js');
  const menu = lire('src/components/admin/AdminSidebar.js');
  const aide = lire('src/app/admin/aide/page.js');

  it('s\'ouvre en grande modale, gardée contre la perte d\'une saisie, Fermer compris', () => {
    expect(modale).toContain('width="820px"');
    expect(modale).toContain('isDirty={isDirty}');
    expect(modale).toContain('<button type="button" className="admin-btn-ghost" onClick={close} disabled={busy}>');
  });

  it('ne publie que la version enregistrée', () => {
    expect(modale).toContain('disabled={busy || isDirty}');
  });

  it('dit, sous la case photo, que la vignette tient la place tant que la photo n\'est pas en ligne', () => {
    expect(modale).toContain('la fiche publique montre la vignette à pictogramme, case cochée ou non.');
    expect(modale).not.toContain('image cassée');
  });

  it('porte son titre dans le fil d\'Ariane', () => {
    expect(lire('src/components/admin/AdminHeader.js')).toContain("'/admin/recettes': 'Recettes',");
  });

  it('se range après Produits dans le menu', () => {
    expect(menu).toMatch(/path: '\/admin\/produits' },\s+{ title: 'Recettes', path: '\/admin\/recettes' }/);
  });

  it('renvoie l\'équipe vers la personne qui s\'occupe du site pour une photo', () => {
    expect(aide).toContain('envoyez-la à la personne qui s’occupe du site');
    expect(aide).not.toContain('Ludovic');
  });

  it('dit, dans l\'Aide, que la vignette tient la place tant que la photo n\'est pas en ligne', () => {
    expect(aide).toContain('d’ici là, la fiche publique montre la vignette à pictogramme, case cochée ou non.');
    expect(aide).not.toContain('image cassée');
  });
});
