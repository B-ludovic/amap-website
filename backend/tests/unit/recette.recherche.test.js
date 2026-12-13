/* La recherche par mots se fait dans src/data/recettes.json, sans réseau :
   tous les mots dans le titre ou les ingrédients, le titre d'abord. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { appeler } from '../helpers/expressFactice.js';

const traduire = vi.hoisted(() => vi.fn(async (texte) => ({ text: texte })));

vi.mock('google-translate-api-x', () => ({ default: traduire }));
vi.mock('../../src/config/database.js', () => ({ prisma: {} }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');
const { searchRecipes } = await import('../../src/controllers/recipes.controller.js');

const recettes = JSON.parse(readFileSync(new URL('../../src/data/recettes.json', import.meta.url), 'utf8'));
const ids = (resultats) => resultats.map(r => r.id);

let fetchFactice;

beforeEach(() => {
  fetchFactice = vi.fn();
  vi.stubGlobal('fetch', fetchFactice);
  traduire.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Recherche dans le fichier', () => {
  it('rend chaque résultat sous la forme d\'une liste, comme au temps de TheMealDB', () => {
    const [premier] = recipeService.searchRecipes('velouté');
    const recette = recettes.find(r => r.id === premier.id);

    expect(premier).toEqual({
      id: recette.id,
      title: recette.title,
      image: recette.image,
      readyInMinutes: recette.readyInMinutes,
      servings: recette.servings,
      ...recipeService.mealMeta(recette),
    });
    expect(Object.keys(premier)).toEqual([
      'id', 'title', 'image', 'readyInMinutes', 'servings', 'category',
      'categoryLabel', 'area', 'areaLabel', 'isVegetarian', 'isVegan',
    ]);
  });

  it('met d\'abord les titres qui portent le mot, puis les ingrédients, et s\'arrête à douze', () => {
    expect(ids(recipeService.searchRecipes('carotte'))).toEqual(
      ['31', '38', '40', '53', '76', '86', '96', '98', '14', '16', '17', '29']
    );
  });

  it('ignore la casse, les accents et le pluriel', () => {
    expect(ids(recipeService.searchRecipes('Carottes'))).toEqual(ids(recipeService.searchRecipes('carotte')));
    expect(ids(recipeService.searchRecipes('veloute'))).toEqual(['11', '19', '21', '34', '58', '78']);
    expect(ids(recipeService.searchRecipes('VELOUTÉS'))).toEqual(['11', '19', '21', '34', '58', '78']);
    expect(ids(recipeService.searchRecipes('œufs'))).toEqual(ids(recipeService.searchRecipes('oeuf')));
  });

  it('exige tous les mots, et ignore les petits mots', () => {
    expect(ids(recipeService.searchRecipes('salade aux radis'))).toEqual(['59', '2', '20', '82']);
    expect(ids(recipeService.searchRecipes('Choux-fleurs'))).toEqual(['27', '91', '29']);
    expect(recipeService.searchRecipes('de la')).toEqual([]);
  });

  it('cherche des mots entiers : « pois » ne trouve ni le poivre ni le poivron', () => {
    const resultats = recipeService.searchRecipes('pois');
    const noms = new Set(resultats.flatMap(r => recettes.find(x => x.id === r.id).extendedIngredients.map(i => i.name)));

    expect(ids(resultats)).toEqual(['4', '14', '21', '23', '44', '45', '64', '81', '89', '91']);
    expect([...noms].filter(n => /pois/i.test(n))).toEqual(['Petit pois', 'Pois chiches']);
  });

  it('cherche des mots entiers : « œuf » ne trouve pas le bœuf, ni « pignon » le champignon', () => {
    expect(ids(recipeService.searchRecipes('œuf'))).toEqual(
      ['80', '82', '1', '2', '24', '30', '31', '41', '50', '54', '60', '73']
    );
    const pignons = recipeService.searchRecipes('pignon');
    expect(pignons.length).toBeGreaterThan(0);
    expect(pignons.every(r => recettes.find(x => x.id === r.id).extendedIngredients.some(i => i.name === 'Pignon de pin'))).toBe(true);
  });

  it('garde intacts les mots de trois lettres', () => {
    expect(recipeService.searchWords('Jus de riz aux pois')).toEqual(['jus', 'riz', 'poi']);
  });

  it('trouve une recette par un ingrédient que son titre ne nomme pas', () => {
    const resultats = recipeService.searchRecipes('oignon');

    expect(resultats).toHaveLength(12);
    expect(resultats.every(r => !/oignon/i.test(r.title))).toBe(true);
  });

  it('respecte le nombre de résultats demandé', () => {
    expect(recipeService.searchRecipes('oignon', 5)).toHaveLength(5);
  });

  it('ne sort ni vers TheMealDB ni vers le traducteur', () => {
    ['carotte', 'salade aux radis', 'pois', 'z'.repeat(60)].forEach(q => recipeService.searchRecipes(q));

    expect(fetchFactice).not.toHaveBeenCalled();
    expect(traduire).not.toHaveBeenCalled();
  });
});

describe('Terme reçu par la route publique', () => {
  it.each([
    ['un terme de 61 caractères', { query: 'a'.repeat(61) }],
    ['un terme répété en tableau', { query: ['tomate', 'radis'] }],
    ['un terme anglais de 61 caractères', { query: 'tomate', queryEn: 'a'.repeat(61) }],
  ])('refuse %s', async (_cas, query) => {
    const { statut, message } = await appeler(searchRecipes, { query });

    expect(statut).toBe(400);
    expect(message).toBe('La recherche est limitée à 60 caractères');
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
