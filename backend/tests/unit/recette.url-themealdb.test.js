/* Un identifiant repris d'une recherche ne doit pas ajouter de paramètre à la
   requête envoyée à TheMealDB : « 52772&c=Dessert » doit partir encodé. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('google-translate-api-x', () => ({ default: async (texte) => ({ text: texte }) }));
vi.mock('../../src/config/database.js', () => ({ prisma: {} }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');

const INJECTE = '52772&c=Dessert';
const ATTENDU = 'https://www.themealdb.com/api/json/v1/1/lookup.php?i=52772%26c%3DDessert';

let fetchFactice;

beforeEach(() => {
  fetchFactice = vi.fn(async () => ({ ok: false, status: 404 }));
  vi.stubGlobal('fetch', fetchFactice);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Identifiant transmis à TheMealDB', () => {
  it('encode l\'identifiant d\'un plat repris d\'une recherche', async () => {
    await expect(recipeService.lookupMeal(INJECTE)).resolves.toBeNull();

    expect(fetchFactice).toHaveBeenCalledWith(ATTENDU);
  });
});
