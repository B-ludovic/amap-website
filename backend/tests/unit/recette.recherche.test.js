/* La recherche par mots se fait en base, sans réseau, parmi les recettes
   publiées : tous les mots dans le titre ou les ingrédients, le titre d'abord. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { tableDesRecettes, recettesDuFichier, enLigne } from '../helpers/recettesEnBase.js';

const base = vi.hoisted(() => ({}));

vi.mock('../../src/config/database.js', () => ({ prisma: base }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');
const { searchRecipes } = await import('../../src/controllers/recipes.controller.js');

const recettes = recettesDuFichier();
const ids = (resultats) => resultats.map(r => r.id);

let fetchFactice;

beforeEach(() => {
  fetchFactice = vi.fn();
  vi.stubGlobal('fetch', fetchFactice);
  base.recipe = tableDesRecettes();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Recherche en base', () => {
  it('rend chaque résultat comme un extrait de la fiche, ingrédients compris', async () => {
    const [premier] = await recipeService.searchRecipes('velouté');
    const recette = recettes.find(r => r.id === premier.id);

    expect(premier).toEqual({
      id: recette.id,
      title: recette.title,
      image: recette.image,
      readyInMinutes: recette.readyInMinutes,
      servings: recette.servings,
      extendedIngredients: recette.extendedIngredients,
      ...recipeService.mealMeta(recette),
    });
    expect(Object.keys(premier)).toEqual([
      'id', 'title', 'image', 'readyInMinutes', 'servings', 'extendedIngredients', 'category',
      'categoryLabel', 'area', 'areaLabel', 'isVegetarian', 'isVegan',
    ]);
  });

  it('met d\'abord les titres qui portent le mot, puis les ingrédients, et s\'arrête à douze', async () => {
    expect(ids(await recipeService.searchRecipes('carotte'))).toEqual(
      ['31', '38', '40', '53', '76', '86', '96', '98', '14', '16', '17', '29']
    );
  });

  it('ignore la casse, les accents et le pluriel', async () => {
    expect(ids(await recipeService.searchRecipes('Carottes'))).toEqual(ids(await recipeService.searchRecipes('carotte')));
    expect(ids(await recipeService.searchRecipes('veloute'))).toEqual(['11', '19', '21', '34', '58', '78']);
    expect(ids(await recipeService.searchRecipes('VELOUTÉS'))).toEqual(['11', '19', '21', '34', '58', '78']);
    expect(ids(await recipeService.searchRecipes('œufs'))).toEqual(ids(await recipeService.searchRecipes('oeuf')));
  });

  it('exige tous les mots, et ignore les petits mots', async () => {
    expect(ids(await recipeService.searchRecipes('salade aux radis'))).toEqual(['59', '2', '20', '82']);
    expect(ids(await recipeService.searchRecipes('Choux-fleurs'))).toEqual(['27', '91', '29']);
    expect(await recipeService.searchRecipes('de la')).toEqual([]);
  });

  it('cherche des mots entiers : « pois » ne trouve ni le poivre ni le poivron', async () => {
    const resultats = await recipeService.searchRecipes('pois');
    const noms = new Set(resultats.flatMap(r => recettes.find(x => x.id === r.id).extendedIngredients.map(i => i.name)));

    expect(ids(resultats)).toEqual(['4', '14', '21', '23', '44', '45', '64', '81', '89', '91']);
    expect([...noms].filter(n => /pois/i.test(n))).toEqual(['Petit pois', 'Pois chiches']);
  });

  it('cherche des mots entiers : « œuf » ne trouve pas le bœuf, ni « pignon » le champignon', async () => {
    expect(ids(await recipeService.searchRecipes('œuf'))).toEqual(
      ['80', '82', '1', '2', '24', '30', '31', '41', '50', '54', '60', '73']
    );
    const pignons = await recipeService.searchRecipes('pignon');
    expect(pignons.length).toBeGreaterThan(0);
    expect(pignons.every(r => recettes.find(x => x.id === r.id).extendedIngredients.some(i => i.name === 'Pignon de pin'))).toBe(true);
  });

  it('garde intacts les mots de trois lettres', () => {
    expect(recipeService.searchWords('Jus de riz aux pois')).toEqual(['jus', 'riz', 'poi']);
  });

  it('trouve une recette par un ingrédient que son titre ne nomme pas', async () => {
    const resultats = await recipeService.searchRecipes('oignon');

    expect(resultats).toHaveLength(12);
    expect(resultats.every(r => !/oignon/i.test(r.title))).toBe(true);
  });

  it('respecte le nombre de résultats demandé', async () => {
    expect(await recipeService.searchRecipes('oignon', 5)).toHaveLength(5);
  });

  it('laisse de côté les recettes en brouillon', async () => {
    base.recipe = tableDesRecettes(recettes.map(r => enLigne(r, { isPublished: r.id !== '11' })));

    expect(ids(await recipeService.searchRecipes('veloute'))).toEqual(['19', '21', '34', '58', '78']);
  });

  it('ne sort pas sur le réseau', async () => {
    await Promise.all(['carotte', 'salade aux radis', 'pois', 'z'.repeat(60)].map(q => recipeService.searchRecipes(q)));

    expect(fetchFactice).not.toHaveBeenCalled();
  });
});

describe('Terme reçu par la route publique', () => {
  it.each([
    ['un terme de 61 caractères', { query: 'a'.repeat(61) }],
    ['un terme répété en tableau', { query: ['tomate', 'radis'] }],
  ])('refuse %s', async (_cas, query) => {
    const { statut, message } = await appeler(searchRecipes, { query });

    expect(statut).toBe(400);
    expect(message).toBe('La recherche est limitée à 60 caractères');
  });

  it('ignore queryEn, même long', async () => {
    const { statut, corps } = await appeler(searchRecipes, { query: { query: 'velouté', queryEn: 'a'.repeat(61) } });

    expect(statut).toBe(200);
    expect(corps.data).toHaveLength(6);
  });

  it('répond par une liste vide à un terme de 60 caractères sans recette', async () => {
    const { statut, corps } = await appeler(searchRecipes, { query: { query: 'z'.repeat(60) } });

    expect(statut).toBe(200);
    expect(corps).toEqual({ success: true, data: [] });
  });

  it('sert au plus douze recettes', async () => {
    const { statut, corps } = await appeler(searchRecipes, { query: { query: 'oignon' } });

    expect(statut).toBe(200);
    expect(corps.data).toHaveLength(12);
  });
});
