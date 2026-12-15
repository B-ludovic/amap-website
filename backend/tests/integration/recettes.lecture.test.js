/* Le service lit les recettes publiées par le vrai client Prisma : un brouillon
   n'est servi nulle part, et un numéro trop grand pour la colonne reçoit un 404
   au lieu d'une erreur de Prisma. L'orthographe établie se lit dans la même base. */

import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../src/config/database.js';
import recipeService from '../../src/services/recipe.service.js';
import { recettesDuFichier } from '../helpers/recettesEnBase.js';

const fichier = recettesDuFichier();

const BROUILLON = {
  title: 'Velouté de brouillon jamais publié',
  readyInMinutes: 10,
  servings: 2,
  category: 'Starter',
  steps: [{ text: 'Mixez.', ingredients: ['Topinambour'] }],
  extendedIngredients: [{ name: 'Topinambour', measure: '1 kg' }],
};

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Lecture des recettes en base', () => {
  it('sert la fiche d\'une recette publiée, telle que la migration l\'a versée', async () => {
    expect(await recipeService.getRecipeDetails('1')).toMatchObject(fichier[0]);
  });

  it('suggère pour un panier les recettes attendues, dans l\'ordre des numéros à égalité', async () => {
    const resultats = await recipeService.findByIngredients(['Poireau', 'Carotte', 'Pommes de terre']);

    expect(resultats.map(r => r.id)).toEqual(['16', '19', '34', '40', '53', '57']);
  });

  it('répond 404, et non 500, à un numéro au-delà de la colonne Int', async () => {
    await expect(recipeService.getRecipeDetails('2147483648')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('lit l\'orthographe établie des ingrédients dans le catalogue et les recettes', async () => {
    const aligner = await recipeService.ingredientAligner();

    expect(aligner('oeuf')).toBe('Œuf');
    expect(aligner('POMME  DE TERRE')).toBe('Pomme de terre');
    expect(aligner('Truffe blanche')).toBe('Truffe blanche');
  });

  it('ne sert un brouillon ni en fiche, ni en recherche, ni en suggestion', async () => {
    const brouillon = await prisma.recipe.create({ data: BROUILLON });
    try {
      await expect(recipeService.getRecipeDetails(String(brouillon.id))).rejects.toMatchObject({ statusCode: 404 });
      expect(await recipeService.searchRecipes('jamais publié')).toEqual([]);
      expect((await recipeService.findByIngredients(['Topinambour'], 12)).map(r => r.id)).not.toContain(String(brouillon.id));
    } finally {
      await prisma.recipe.delete({ where: { id: brouillon.id } });
    }
  });
});
