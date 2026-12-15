/* La fiche se lit en base, sans réseau, publiée seulement : instructions,
   résumé, libellés et badges se calculent à la lecture. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { tableDesRecettes, recettesDuFichier, enLigne } from '../helpers/recettesEnBase.js';

const base = vi.hoisted(() => ({}));

vi.mock('../../src/config/database.js', () => ({ prisma: base }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');
const { getRecipeById } = await import('../../src/controllers/recipes.controller.js');

const recettes = recettesDuFichier();

const CHAMPS_DE_LA_REPONSE = [
  'id', 'title', 'image', 'readyInMinutes', 'servings', 'instructions', 'steps',
  'extendedIngredients', 'sourceUrl', 'summary', 'category', 'categoryLabel',
  'area', 'areaLabel', 'isVegetarian', 'isVegan',
];

let fetchFactice;

beforeEach(() => {
  fetchFactice = vi.fn();
  vi.stubGlobal('fetch', fetchFactice);
  base.recipe = tableDesRecettes();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Fiche lue en base', () => {
  it('rend les seize champs de la réponse, dans le même ordre qu\'avant', async () => {
    expect(Object.keys(await recipeService.getRecipeDetails('1'))).toEqual(CHAMPS_DE_LA_REPONSE);
  });

  it('recopie tels quels les champs de la recette, numéro en chaîne', async () => {
    for (const recette of recettes) {
      const fiche = await recipeService.getRecipeDetails(recette.id);
      for (const champ of Object.keys(recette)) {
        expect(fiche[champ], `#${recette.id} ${champ}`).toEqual(recette[champ]);
      }
    }
  });

  it('joint les étapes par une ligne vide pour former les instructions', async () => {
    const fiche = await recipeService.getRecipeDetails('1');
    expect(fiche.instructions).toBe(recettes[0].steps.map(etape => etape.text).join('\n\n'));
  });

  it('coupe le résumé à la dernière phrase entière, ou au mot avec des points de suspension', async () => {
    expect((await recipeService.getRecipeDetails('1')).summary).toBe(
      'Mélangez la farine de blé T80, le beurre coupé en dés, une pincée de sel et l\'eau pour former une boule de pâte, puis laissez-la reposer 20 minutes. Préchauffez le four à 200 °C.'
    );
    expect((await recipeService.getRecipeDetails('42')).summary).toBe(
      'Écossez les fèves, plongez-les 4 minutes dans l\'eau bouillante, égouttez-les et retirez leur fine peau. Lavez la roquette et hachez l\'ail frais, puis mixez-les avec le parmesan, les pignons de pin, l\'huile d\'olive et le…'
    );
  });

  it.each([
    ['1', 'Vegetarian', 'Végétarien', 'Française', true, false],
    ['6', 'Vegan', 'Végétalien', 'Française', true, true],
    ['8', 'Pork', 'Porc', 'Française', false, false],
    ['76', 'Beef', 'Bœuf', 'Coréenne', false, false],
  ])('#%s : catégorie %s traduite en « %s », origine « %s », badges par catégorie', async (id, categorie, libelle, origine, vegetarien, vegetalien) => {
    expect(await recipeService.getRecipeDetails(id)).toMatchObject({
      category: categorie,
      categoryLabel: libelle,
      areaLabel: origine,
      isVegetarian: vegetarien,
      isVegan: vegetalien,
    });
  });

  it('ne sort pas sur le réseau', async () => {
    await Promise.all(recettes.map(recette => recipeService.getRecipeDetails(recette.id)));

    expect(fetchFactice).not.toHaveBeenCalled();
  });

  it('refuse un id absent de la base par une erreur 404', async () => {
    await expect(recipeService.getRecipeDetails('52772')).rejects.toMatchObject({ statusCode: 404, message: 'Recette introuvable' });
  });

  it('refuse une recette en brouillon par la même erreur 404', async () => {
    base.recipe = tableDesRecettes([enLigne(recettes[0]), enLigne(recettes[1], { isPublished: false })]);

    await expect(recipeService.getRecipeDetails('2')).rejects.toMatchObject({ statusCode: 404, message: 'Recette introuvable' });
    expect((await recipeService.getRecipeDetails('1')).title).toBe(recettes[0].title);
  });

  it('répond 404 sans interroger la base au-delà de la colonne Int', async () => {
    const findUnique = vi.spyOn(base.recipe, 'findUnique');

    await expect(recipeService.getRecipeDetails('2147483648')).rejects.toMatchObject({ statusCode: 404 });
    await expect(recipeService.getRecipeDetails('99999999999999999999')).rejects.toMatchObject({ statusCode: 404 });
    expect(findUnique).not.toHaveBeenCalled();

    await recipeService.getRecipeDetails('2147483647').catch(() => {});
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 2147483647, isPublished: true } });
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

  it('sert la fiche d\'un id en base', async () => {
    const { statut, corps } = await appeler(getRecipeById, { params: { id: '100' } });

    expect(statut).toBe(200);
    expect(corps).toEqual({ success: true, data: await recipeService.getRecipeDetails('100') });
    expect(corps.data.title).toBe(recettes[99].title);
  });
});
