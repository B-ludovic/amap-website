/* Une recette saisie dans l'admin : chaque texte est normalisé, chaque nom
   d'ingrédient prend l'orthographe établie, puis les mots et les caractères se
   comptent. Les recettes d'origine passent toutes, à l'identique. */

import { describe, it, expect } from 'vitest';
import { buildRecipeSchema, RECIPE_LIMITS } from '../../src/utils/validation.schemas.js';
import { normalizeRecipeText, normalizeRecipeMeasure, countWords, ingredientKey } from '../../src/utils/normalize.js';
import { recettesDuFichier } from '../helpers/recettesEnBase.js';

const schema = buildRecipeSchema();

const RECETTE = {
  title: 'Tarte aux poireaux',
  readyInMinutes: 45,
  servings: 4,
  category: 'Vegetarian',
  area: 'French',
  extendedIngredients: [
    { name: 'Poireau', measure: '3' },
    { name: 'Crème fraîche', measure: '20 cl' },
  ],
  steps: [
    { text: 'Émincez les poireaux.', ingredients: ['Poireau'] },
    { text: 'Faites-les fondre.', ingredients: [] },
    { text: 'Ajoutez la crème et enfournez.', ingredients: ['Crème fraîche'] },
  ],
};

const SANS_CITATION = RECETTE.steps.map(({ text }) => ({ text }));

const avec = (champs) => ({ ...RECETTE, ...champs });
const mots = (n) => Array.from({ length: n }, (_, i) => `mot${i}`).join(' ');
const message = (saisie, aligner) => {
  const resultat = buildRecipeSchema(aligner).safeParse(saisie);
  return resultat.success ? null : resultat.error.issues[0].message;
};
const lu = (saisie, aligner) => buildRecipeSchema(aligner).parse(saisie);

describe('Normalisation d\'un texte de recette', () => {
  it('compose l\'Unicode : un « é » en deux caractères devient un seul', () => {
    const decompose = 'Velouté';
    expect(normalizeRecipeText(decompose)).toBe('Velouté');
    expect(normalizeRecipeText(decompose)).toHaveLength(7);
  });

  it('redresse les apostrophes courbes, comme dans les recettes d\'origine', () => {
    expect(normalizeRecipeText('l’eau et l‘huile')).toBe('L\'eau et l\'huile');
    expect(normalizeRecipeMeasure('1 c. à s. d’huile')).toBe('1 c. à s. d\'huile');
  });

  it('resserre tabulations, retours à la ligne et espaces insécables', () => {
    expect(normalizeRecipeText(' \tTarte\n\naux  poireaux  ')).toBe('Tarte aux poireaux');
  });

  it('met la première lettre en majuscule et garde le reste tel que saisi', () => {
    expect(normalizeRecipeText('noix de Saint-Jacques et farine T80')).toBe('Noix de Saint-Jacques et farine T80');
    expect(normalizeRecipeText('éPINARD')).toBe('ÉPINARD');
  });

  it('laisse la mesure en minuscules', () => {
    expect(normalizeRecipeMeasure('  500   g ')).toBe('500 g');
    expect(normalizeRecipeMeasure('q.s.')).toBe('q.s.');
  });

  it('compte un mot d\'une espace à l\'autre', () => {
    expect(countWords('Mélangez l\'eau, laissez-la reposer à 200 °C')).toBe(7);
    expect(countWords('')).toBe(0);
    expect(countWords('  ')).toBe(0);
  });
});

describe('Recette saisie', () => {
  it('rend la recette normalisée, sans origine ni photo par défaut', () => {
    const { area, ...sansOrigine } = RECETTE;
    expect(lu(sansOrigine)).toEqual({ ...sansOrigine, area: null, hasPhoto: false });
    expect(lu(avec({ area: '' })).area).toBeNull();
  });

  it('normalise chaque texte avant de compter', () => {
    const saisie = avec({
      title: '  tarte  aux\tpoireaux ',
      extendedIngredients: [{ name: ' poireau ', measure: ' 3 ' }, { name: 'crème  fraîche', measure: '20  cl' }],
      steps: [{ text: 'émincez’ les poireaux.' }, { text: 'faites-les fondre.' }, { text: 'ajoutez la crème.' }],
    });

    expect(lu(saisie)).toMatchObject({
      title: 'Tarte aux poireaux',
      extendedIngredients: [{ name: 'Poireau', measure: '3' }, { name: 'Crème fraîche', measure: '20 cl' }],
      steps: [{ text: 'Émincez\' les poireaux.' }, { text: 'Faites-les fondre.' }, { text: 'Ajoutez la crème.' }],
    });
  });

  it('ne garde que les champs de la saisie', () => {
    const recette = lu(avec({ id: 7, image: 'https://ailleurs.example/x.jpg', isPublished: true, sourceUrl: 'x' }));
    expect(Object.keys(recette).sort()).toEqual(
      ['area', 'category', 'extendedIngredients', 'hasPhoto', 'readyInMinutes', 'servings', 'steps', 'title']
    );
  });

  it('garde la case de la photo', () => {
    expect(lu(avec({ hasPhoto: true })).hasPhoto).toBe(true);
    expect(message(avec({ hasPhoto: 'oui' }))).toBe('Photo en ligne : oui ou non');
  });
});

describe('Plafonds en mots et en caractères', () => {
  it('valent 12, 50, 5 et 4 mots, de 3 à 8 étapes, de 2 à 20 ingrédients', () => {
    expect(RECIPE_LIMITS).toEqual({
      title:       { words: 12, chars: 90 },
      step:        { words: 50, chars: 350 },
      ingredient:  { words: 5, chars: 50 },
      measure:     { words: 4, chars: 30 },
      steps:       { min: 3, max: 8 },
      ingredients: { min: 2, max: 20 },
      minutes:     { min: 1, max: 720 },
      servings:    { min: 1, max: 20 },
    });
  });

  it.each([
    ['titre', (t) => avec({ title: t }), RECIPE_LIMITS.title, 'Titre'],
    ['étape', (t) => avec({ steps: [RECETTE.steps[0], { text: t }, RECETTE.steps[2]] }), RECIPE_LIMITS.step, 'Étape 2'],
    ['nom d\'ingrédient', (t) => avec({ extendedIngredients: [RECETTE.extendedIngredients[0], { name: t, measure: '1' }], steps: SANS_CITATION }), RECIPE_LIMITS.ingredient, 'Ingrédient 2'],
    ['mesure', (t) => avec({ extendedIngredients: [RECETTE.extendedIngredients[0], { name: 'Sel', measure: t }], steps: SANS_CITATION }), RECIPE_LIMITS.measure, 'Mesure de l\'ingrédient 2'],
  ])('%s : accepte le plafond de mots, refuse un mot de plus', (_champ, saisie, { words }, libelle) => {
    expect(message(saisie(mots(words)))).toBeNull();
    expect(message(saisie(mots(words + 1)))).toBe(`${libelle} : ${words} mots maximum`);
  });

  it.each([
    ['titre', (t) => avec({ title: t }), RECIPE_LIMITS.title, 'Titre'],
    ['étape', (t) => avec({ steps: [RECETTE.steps[0], { text: t }, RECETTE.steps[2]] }), RECIPE_LIMITS.step, 'Étape 2'],
    ['nom d\'ingrédient', (t) => avec({ extendedIngredients: [RECETTE.extendedIngredients[0], { name: t, measure: '1' }], steps: SANS_CITATION }), RECIPE_LIMITS.ingredient, 'Ingrédient 2'],
    ['mesure', (t) => avec({ extendedIngredients: [RECETTE.extendedIngredients[0], { name: 'Sel', measure: t }], steps: SANS_CITATION }), RECIPE_LIMITS.measure, 'Mesure de l\'ingrédient 2'],
  ])('%s : un seul mot sans fin s\'arrête aux caractères', (_champ, saisie, { chars }, libelle) => {
    expect(message(saisie('A'.repeat(chars)))).toBeNull();
    expect(message(saisie('A'.repeat(chars + 1)))).toBe(`${libelle} : ${chars} caractères maximum`);
  });

  it('compte après avoir resserré : deux espaces ne font pas un mot de plus', () => {
    const douze = mots(RECIPE_LIMITS.title.words).replace(/ /g, '  ');
    expect(message(avec({ title: ` ${douze} ` }))).toBeNull();
  });

  it('refuse un texte vide, même fait d\'espaces', () => {
    expect(message(avec({ title: '   ' }))).toBe('Titre requis');
    expect(message(avec({ steps: [RECETTE.steps[0], { text: ' \n ' }, RECETTE.steps[2]] }))).toBe('Étape 2 : texte requis');
    expect(message(avec({ extendedIngredients: [RECETTE.extendedIngredients[0], { name: ' ', measure: '1' }], steps: SANS_CITATION }))).toBe('Ingrédient 2 : nom requis');
    expect(message(avec({ extendedIngredients: [RECETTE.extendedIngredients[0], { name: 'Sel', measure: '' }], steps: SANS_CITATION }))).toBe('Ingrédient 2 : mesure requise');
  });
});

describe('Nombres et listes', () => {
  it.each([
    [{ readyInMinutes: 0 }, 'Durée (minutes) : 1 minimum'],
    [{ readyInMinutes: 721 }, 'Durée (minutes) : 720 maximum'],
    [{ readyInMinutes: 12.5 }, 'Durée (minutes) : nombre entier requis'],
    [{ readyInMinutes: '45' }, 'Durée requise'],
    [{ servings: 0 }, 'Parts : 1 minimum'],
    [{ servings: 21 }, 'Parts : 20 maximum'],
  ])('refuse %o', (champs, attendu) => {
    expect(message(avec(champs))).toBe(attendu);
  });

  it('accepte les bornes de la durée et des parts', () => {
    expect(message(avec({ readyInMinutes: 1, servings: 1 }))).toBeNull();
    expect(message(avec({ readyInMinutes: 720, servings: 20 }))).toBeNull();
  });

  it('compte de 3 à 8 étapes', () => {
    const etape = { text: 'Servez.' };
    expect(message(avec({ steps: [etape, etape] }))).toBe('De 3 à 8 étapes');
    expect(message(avec({ steps: Array(8).fill(etape) }))).toBeNull();
    expect(message(avec({ steps: Array(9).fill(etape) }))).toBe('De 3 à 8 étapes');
  });

  it('compte de 2 à 20 ingrédients', () => {
    const liste = (n) => Array.from({ length: n }, (_, i) => ({ name: `Produit ${i}`, measure: '1' }));
    expect(message(avec({ extendedIngredients: liste(1), steps: SANS_CITATION }))).toBe('De 2 à 20 ingrédients');
    expect(message(avec({ extendedIngredients: liste(20), steps: SANS_CITATION }))).toBeNull();
    expect(message(avec({ extendedIngredients: liste(21), steps: SANS_CITATION }))).toBe('De 2 à 20 ingrédients');
  });

  it('connaît les catégories et les origines du service, et elles seules', () => {
    expect(message(avec({ category: 'Végétarien' }))).toBe('Catégorie inconnue');
    expect(message(avec({ area: 'Française' }))).toBe('Origine inconnue');
    expect(message(avec({ category: 'Beef', area: 'South Korean' }))).toBeNull();
  });
});

describe('Ingrédients cités par les étapes', () => {
  it('les range une fois chacun, dans l\'ordre de la liste, à l\'orthographe de la liste', () => {
    const recette = lu(avec({ steps: [{ text: 'Tout.', ingredients: ['crème  FRAICHE', 'poireau', 'Poireau'] }, ...RECETTE.steps.slice(1)] }));
    expect(recette.steps[0].ingredients).toEqual(['Poireau', 'Crème fraîche']);
  });

  it('refuse un ingrédient absent de la liste', () => {
    expect(message(avec({ steps: [RECETTE.steps[0], { text: 'Râpez.', ingredients: ['Truffe'] }, RECETTE.steps[2]] })))
      .toBe('Étape 2 : « Truffe » n\'est pas dans la liste des ingrédients');
  });

  it('refuse un ingrédient écrit deux fois, à la casse et aux accents près', () => {
    expect(message(avec({ extendedIngredients: [...RECETTE.extendedIngredients, { name: 'creme  FRAÎCHE', measure: '1' }] })))
      .toBe('« Creme FRAÎCHE » figure deux fois dans les ingrédients');
  });
});

describe('Orthographe établie', () => {
  const connus = new Map([['oeuf', 'Œuf'], ['pomme de terre', 'Pomme de terre']]);
  const aligner = (nom) => connus.get(ingredientKey(nom)) ?? nom;

  it('réécrit un nom connu à son orthographe, dans la liste comme dans les étapes', () => {
    const recette = lu(avec({
      extendedIngredients: [{ name: 'oeuf', measure: '2' }, { name: 'POMME  DE TERRE', measure: '1 kg' }],
      steps: [{ text: 'Cuisez.', ingredients: ['pomme de terre', 'OEUF'] }, { text: 'Écrasez.' }, { text: 'Servez.' }],
    }), aligner);

    expect(recette.extendedIngredients.map(({ name }) => name)).toEqual(['Œuf', 'Pomme de terre']);
    expect(recette.steps[0].ingredients).toEqual(['Œuf', 'Pomme de terre']);
  });

  it('laisse un nom inconnu tel que normalisé', () => {
    expect(lu(avec({ extendedIngredients: [{ name: 'topinambour', measure: '1 kg' }, RECETTE.extendedIngredients[1]], steps: SANS_CITATION }), aligner)
      .extendedIngredients[0].name).toBe('Topinambour');
  });

  it('compte le doublon après l\'alignement', () => {
    expect(message(avec({ extendedIngredients: [{ name: 'Œuf', measure: '1' }, { name: 'oeuf', measure: '2' }], steps: SANS_CITATION }), aligner))
      .toBe('« Œuf » figure deux fois dans les ingrédients');
  });
});

describe('Recettes d\'origine', () => {
  const recettes = recettesDuFichier();
  const connus = new Map(recettes.flatMap(r => r.extendedIngredients.map(({ name }) => [ingredientKey(name), name])));
  const aligner = (nom) => connus.get(ingredientKey(nom)) ?? nom;

  it('passent toutes le schéma et en ressortent à l\'identique', () => {
    for (const { id, image, sourceUrl, ...saisie } of recettes) {
      const resultat = schema.safeParse(saisie);
      expect(resultat.error?.issues[0].message, `#${id}`).toBeUndefined();
      expect(buildRecipeSchema(aligner).parse(saisie), `#${id}`).toEqual({ ...saisie, hasPhoto: false });
    }
  });
});
