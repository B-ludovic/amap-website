/* La fiche se lit dans src/data/recettes.json, sans réseau : instructions,
   résumé, libellés et badges se calculent à la lecture. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { appeler } from '../helpers/expressFactice.js';

const traduire = vi.hoisted(() => vi.fn(async (texte) => ({ text: texte })));

vi.mock('google-translate-api-x', () => ({ default: traduire }));
vi.mock('../../src/config/database.js', () => ({ prisma: {} }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');
const { getRecipeById } = await import('../../src/controllers/recipes.controller.js');

const recettes = JSON.parse(readFileSync(new URL('../../src/data/recettes.json', import.meta.url), 'utf8'));

const CHAMPS_DE_LA_REPONSE = [
  'id', 'title', 'image', 'readyInMinutes', 'servings', 'instructions', 'steps',
  'extendedIngredients', 'sourceUrl', 'summary', 'category', 'categoryLabel',
  'area', 'areaLabel', 'isVegetarian', 'isVegan',
];

let fetchFactice;

beforeEach(() => {
  fetchFactice = vi.fn();
  vi.stubGlobal('fetch', fetchFactice);
  traduire.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Fiche lue dans le fichier', () => {
  it('rend les seize champs de la réponse, dans le même ordre qu\'avant', () => {
    expect(Object.keys(recipeService.getRecipeDetails('1'))).toEqual(CHAMPS_DE_LA_REPONSE);
  });

  it('recopie tels quels les champs écrits dans le fichier', () => {
    for (const recette of recettes) {
      const fiche = recipeService.getRecipeDetails(recette.id);
      for (const champ of Object.keys(recette)) {
        expect(fiche[champ], `#${recette.id} ${champ}`).toEqual(recette[champ]);
      }
    }
  });

  it('joint les étapes par une ligne vide pour former les instructions', () => {
    const fiche = recipeService.getRecipeDetails('1');
    expect(fiche.instructions).toBe(recettes[0].steps.map(etape => etape.text).join('\n\n'));
  });

  it('coupe le résumé à la dernière phrase entière, ou au mot avec des points de suspension', () => {
    expect(recipeService.getRecipeDetails('1').summary).toBe(
      'Mélangez la farine de blé T80, le beurre coupé en dés, une pincée de sel et l\'eau pour former une boule de pâte, puis laissez-la reposer 20 minutes. Préchauffez le four à 200 °C.'
    );
    expect(recipeService.getRecipeDetails('42').summary).toBe(
      'Écossez les fèves, plongez-les 4 minutes dans l\'eau bouillante, égouttez-les et retirez leur fine peau. Lavez la roquette et hachez l\'ail frais, puis mixez-les avec le parmesan, les pignons de pin, l\'huile d\'olive et le…'
    );
  });

  it.each([
    ['1', 'Vegetarian', 'Végétarien', 'Française', true, false],
    ['6', 'Vegan', 'Végétalien', 'Française', true, true],
    ['8', 'Pork', 'Porc', 'Française', false, false],
    ['76', 'Beef', 'Bœuf', 'Coréenne', false, false],
  ])('#%s : catégorie %s traduite en « %s », origine « %s », badges par catégorie', (id, categorie, libelle, origine, vegetarien, vegetalien) => {
    expect(recipeService.getRecipeDetails(id)).toMatchObject({
      category: categorie,
      categoryLabel: libelle,
      areaLabel: origine,
      isVegetarian: vegetarien,
      isVegan: vegetalien,
    });
  });

  it('ne sort ni vers TheMealDB ni vers le traducteur', () => {
    recettes.forEach(recette => recipeService.getRecipeDetails(recette.id));

    expect(fetchFactice).not.toHaveBeenCalled();
    expect(traduire).not.toHaveBeenCalled();
  });

  it('refuse un id absent du fichier par une erreur 404', () => {
    expect(() => recipeService.getRecipeDetails('52772')).toThrow(
      expect.objectContaining({ statusCode: 404, message: 'Recette introuvable' })
    );
  });
});

describe('Identifiant reçu par la route publique', () => {
  it.each(['52772&c=Dessert', '52772abc', '-1', ' 52772', '052772', '0', '01'])('refuse « %s » en 400', async (id) => {
    const { statut, message } = await appeler(getRecipeById, { params: { id } });

    expect(statut).toBe(400);
    expect(message).toBe('Identifiant de recette invalide');
  });

  it('répond 404 à un ancien id de TheMealDB', async () => {
    const { statut, message } = await appeler(getRecipeById, { params: { id: '52772' } });

    expect(statut).toBe(404);
    expect(message).toBe('Recette introuvable');
  });

  it('sert la fiche d\'un id du fichier', async () => {
    const { statut, corps } = await appeler(getRecipeById, { params: { id: '100' } });

    expect(statut).toBe(200);
    expect(corps).toEqual({ success: true, data: recipeService.getRecipeDetails('100') });
    expect(corps.data.title).toBe(recettes[99].title);
  });
});
