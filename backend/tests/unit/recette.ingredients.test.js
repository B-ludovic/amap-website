/* Pastilles, « autres idées » et suggestions du panier se lisent en base, sans
   réseau, parmi les recettes publiées : en tête, celles qui utilisent le plus
   de produits demandés. Un nom connu des recettes se compare tel quel, un autre
   par tous ses mots dans un même ingrédient. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { tableDesRecettes, recettesDuFichier, enLigne } from '../helpers/recettesEnBase.js';

const trouverPanier = vi.hoisted(() => vi.fn());
const base = vi.hoisted(() => ({ weeklyBasket: { findUnique: trouverPanier } }));

vi.mock('../../src/config/database.js', () => ({ prisma: base }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');
const { findRecipesByIngredients, getSuggestionsForWeeklyBasket } = await import('../../src/controllers/recipes.controller.js');

const recettes = recettesDuFichier();
const rang = (id) => recettes.findIndex(r => r.id === id);
const ids = (resultats) => resultats.map(r => r.id);

const PANIER = [
  { product: { name: 'Poireau' } },
  { product: { name: 'Carotte' } },
  { product: null, customProductName: 'Pommes de terre' },
  { product: null, customProductName: null },
];

let fetchFactice;

beforeEach(() => {
  fetchFactice = vi.fn();
  vi.stubGlobal('fetch', fetchFactice);
  trouverPanier.mockReset();
  base.recipe = tableDesRecettes();
});

// Filtre comme la base : chaque champ du where doit correspondre.
const enBase = (...paniers) => trouverPanier.mockImplementation(async ({ where }) =>
  paniers.find(p => Object.entries(where).every(([champ, valeur]) => p[champ] === valeur)) ?? null);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Recettes par ingrédients', () => {
  it('rend chaque résultat comme un extrait de la fiche, avec le compte et les produits utilisés', async () => {
    const [premier] = await recipeService.findByIngredients(['Poireau', 'Carotte']);
    const recette = recettes.find(r => r.id === premier.id);

    expect(Object.keys(premier)).toEqual([
      'id', 'title', 'image', 'usedIngredientCount', 'readyInMinutes', 'servings', 'extendedIngredients',
      'category', 'categoryLabel', 'area', 'areaLabel', 'isVegetarian', 'isVegan', 'matchedIngredients',
    ]);
    expect(premier).toMatchObject({
      title: recette.title,
      readyInMinutes: recette.readyInMinutes,
      servings: recette.servings,
      extendedIngredients: recette.extendedIngredients,
      ...recipeService.mealMeta(recette),
    });
  });

  it('compare tel quel un nom connu des recettes : « Pomme » ne prend pas la pomme de terre', async () => {
    const pommes = ['15', '32', '39', '55', '59', '60', '78', '85', '100'];

    expect(ids(await recipeService.findByIngredients(['Pomme'], 12))).toEqual(pommes);
    expect(ids(await recipeService.findByIngredients(['pomme'], 12))).toEqual(pommes);
    expect(ids(await recipeService.findByIngredients(['pomme de terre'], 12))).toEqual(
      ['7', '18', '19', '34', '36', '40', '54', '57', '58', '75', '88', '98']
    );
  });

  it('reconnaît un autre nom par tous ses mots dans un même ingrédient', async () => {
    expect(ids(await recipeService.findByIngredients(['Radis'], 12))).toEqual(['2', '20', '22', '44', '59', '63', '81', '82']);
    expect(await recipeService.findByIngredients(['Carottes nouvelles'])).toEqual([]);
  });

  it('met en tête les recettes qui utilisent le plus de produits, à égalité dans l\'ordre des numéros', async () => {
    const resultats = await recipeService.findByIngredients(['Poireau', 'Carotte', 'Pomme de terre', 'Oignon jaune'], 12);

    expect(resultats[0].usedIngredientCount).toBeGreaterThan(resultats.at(-1).usedIngredientCount);
    resultats.slice(1).forEach((r, i) => {
      const avant = resultats[i];
      expect(r.usedIngredientCount).toBeLessThanOrEqual(avant.usedIngredientCount);
      if (r.usedIngredientCount === avant.usedIngredientCount) expect(rang(r.id)).toBeGreaterThan(rang(avant.id));
    });
    resultats.forEach(r => expect(r.usedIngredientCount).toBe(r.matchedIngredients.length));
  });

  it('nomme les produits utilisés comme ils ont été demandés, une seule fois chacun', async () => {
    const [premier] = await recipeService.findByIngredients(['carotte', 'Carotte', 'CAROTTE']);

    expect(premier.matchedIngredients).toEqual(['carotte']);
    expect(premier.usedIngredientCount).toBe(1);
  });

  it('écarte une recette qui n\'utilise aucun produit, et s\'arrête au nombre demandé', async () => {
    expect(await recipeService.findByIngredients(['Truffe blanche'])).toEqual([]);
    expect(await recipeService.findByIngredients(['de la'])).toEqual([]);
    expect(await recipeService.findByIngredients(['chou'])).toHaveLength(6);
    expect(await recipeService.findByIngredients(['chou'], 3)).toHaveLength(3);
  });

  it('tire du panier les produits et les produits libres, sans les lignes vides', async () => {
    const resultats = await recipeService.getSuggestionsForWeeklyBasket(PANIER);

    expect(resultats.map(r => [r.id, r.matchedIngredients])).toEqual([
      ['16', ['Poireau', 'Carotte']],
      ['19', ['Poireau', 'Pommes de terre']],
      ['34', ['Poireau', 'Pommes de terre']],
      ['40', ['Carotte', 'Pommes de terre']],
      ['53', ['Poireau', 'Carotte']],
      ['57', ['Carotte', 'Pommes de terre']],
    ]);
    expect(await recipeService.getSuggestionsForWeeklyBasket([])).toEqual([]);
  });

  it('laisse de côté les recettes en brouillon', async () => {
    base.recipe = tableDesRecettes(recettes.map(r => enLigne(r, { isPublished: r.id !== '16' })));

    expect(ids(await recipeService.getSuggestionsForWeeklyBasket(PANIER))).toEqual(['19', '34', '40', '53', '57', '58']);
  });

  it('ne sort pas sur le réseau', async () => {
    await recipeService.findByIngredients(['Poireau', 'Radis', 'Truffe blanche']);
    await recipeService.getSuggestionsForWeeklyBasket(PANIER);

    expect(fetchFactice).not.toHaveBeenCalled();
  });
});

describe('Ingrédients reçus par la route publique', () => {
  it.each([
    ['un texte de 61 caractères', { ingredients: 'a'.repeat(61) }, 'La recherche est limitée à 60 caractères'],
    ['des ingrédients répétés en tableau', { ingredients: ['tomate', 'radis'] }, 'La recherche est limitée à 60 caractères'],
    ['six ingrédients', { ingredients: 'a,b,c,d,e,f' }, 'Indiquez entre 1 et 5 ingrédients'],
    ['une liste sans ingrédient', { ingredients: ' , ,' }, 'Indiquez entre 1 et 5 ingrédients'],
    ['treize recettes', { ingredients: 'tomate', number: '13' }, 'Le nombre de recettes demandé va de 1 à 12'],
    ['zéro recette', { ingredients: 'tomate', number: '0' }, 'Le nombre de recettes demandé va de 1 à 12'],
    ['un nombre illisible', { ingredients: 'tomate', number: 'abc' }, 'Le nombre de recettes demandé va de 1 à 12'],
  ])('refuse %s', async (_cas, query, attendu) => {
    const { statut, message } = await appeler(findRecipesByIngredients, { query });

    expect(statut).toBe(400);
    expect(message).toBe(attendu);
  });

  it('ignore queryEn, même long', async () => {
    const { statut, corps } = await appeler(findRecipesByIngredients, { query: { ingredients: 'radis', queryEn: 'a'.repeat(61) } });

    expect(statut).toBe(200);
    expect(corps.data).toHaveLength(6);
  });

  it('sert six recettes par défaut, et jusqu\'à douze sur demande', async () => {
    const parDefaut = await appeler(findRecipesByIngredients, { query: { ingredients: 'chou' } });
    const douze = await appeler(findRecipesByIngredients, {
      query: { ingredients: 'tomate, radis, chou, ail, oignon', number: '12' },
    });

    expect(parDefaut.statut).toBe(200);
    expect(parDefaut.corps.data).toHaveLength(6);
    expect(douze.statut).toBe(200);
    expect(douze.corps.data).toHaveLength(12);
  });
});

describe('Suggestions reçues par la route publique', () => {
  it('répond 404 à un panier introuvable', async () => {
    enBase();

    const { statut, message } = await appeler(getSuggestionsForWeeklyBasket, { params: { weeklyBasketId: 'inconnu' } });

    expect(statut).toBe(404);
    expect(message).toBe('Panier hebdomadaire introuvable');
  });

  it('sert les recettes qui utilisent le plus de produits du panier', async () => {
    enBase({ id: 'panier', isPublished: true, items: PANIER });

    const { statut, corps } = await appeler(getSuggestionsForWeeklyBasket, { params: { weeklyBasketId: 'panier' } });

    expect(statut).toBe(200);
    expect(ids(corps.data)).toEqual(['16', '19', '34', '40', '53', '57']);
  });

  it('répond pour un brouillon comme pour un panier introuvable', async () => {
    enBase({ id: 'brouillon', isPublished: false, items: PANIER });

    const { statut, message, corps } = await appeler(getSuggestionsForWeeklyBasket, { params: { weeklyBasketId: 'brouillon' } });

    expect(statut).toBe(404);
    expect(message).toBe('Panier hebdomadaire introuvable');
    expect(corps.data).toBeUndefined();
  });
});
