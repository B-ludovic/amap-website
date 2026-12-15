/* L'orthographe établie d'un ingrédient vient du catalogue, sa plus ancienne
   fiche en tête, puis des recettes, brouillons compris. Les produits d'exemple
   et les produits supprimés ne comptent pas. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { tableDesRecettes, recettesDuFichier, enLigne } from '../helpers/recettesEnBase.js';

const base = vi.hoisted(() => ({}));

vi.mock('../../src/config/database.js', () => ({ prisma: base }));

const { default: recipeService } = await import('../../src/services/recipe.service.js');

const recettes = recettesDuFichier();
const jour = (n) => new Date(Date.UTC(2026, 0, n));

// Fausse table Product : where et tri par date de création comme la base, sinon aucun ordre garanti.
const tableDesProduits = (lignes) => ({
  async findMany({ where, orderBy, select }) {
    expect(where).toEqual({ isExample: false, deletedAt: null });
    expect(select).toEqual({ name: true });
    const trouves = lignes.filter((p) => p.isExample === false && p.deletedAt === null);
    if (orderBy === undefined) return trouves.reverse().map(({ name }) => ({ name }));
    expect(orderBy).toEqual({ createdAt: 'asc' });
    return trouves.sort((a, b) => a.createdAt - b.createdAt).map(({ name }) => ({ name }));
  },
});

const produit = (name, createdAt, champs = {}) => ({ name, createdAt, isExample: false, deletedAt: null, ...champs });

beforeEach(() => {
  base.product = tableDesProduits([]);
  base.recipe = tableDesRecettes();
});

describe('Orthographe établie des ingrédients', () => {
  it('reprend l\'orthographe des recettes, à la casse, aux accents et aux espaces près', async () => {
    const aligner = await recipeService.ingredientAligner();

    expect(aligner('oeuf')).toBe('Œuf');
    expect(aligner('POMME  DE TERRE')).toBe('Pomme de terre');
    expect(aligner('farine de ble t80')).toBe('Farine de blé T80');
  });

  it('laisse un nom inconnu tel quel', async () => {
    expect((await recipeService.ingredientAligner())('Truffe blanche')).toBe('Truffe blanche');
  });

  it('préfère le catalogue aux recettes, et sa plus ancienne fiche aux suivantes', async () => {
    base.product = tableDesProduits([
      produit('Pomme de Terre', jour(1)),
      produit('Pomme De Terre', jour(3)),
    ]);

    expect((await recipeService.ingredientAligner())('pomme de terre')).toBe('Pomme de Terre');
  });

  it('ignore les produits d\'exemple et les produits supprimés', async () => {
    base.product = tableDesProduits([
      produit('POIREAU', jour(1), { isExample: true }),
      produit('Poireau Bio', jour(1), { deletedAt: jour(2) }),
      produit('poireau bio', jour(1), { isExample: true }),
    ]);
    const aligner = await recipeService.ingredientAligner();

    expect(aligner('poireau')).toBe('Poireau');
    expect(aligner('POIREAU BIO')).toBe('POIREAU BIO');
  });

  it('compte les brouillons : leur orthographe est déjà établie', async () => {
    const brouillon = enLigne({ ...recettes[0], id: '101', extendedIngredients: [{ name: 'Crosne de Chine', measure: '200 g' }] }, { isPublished: false });
    base.recipe = tableDesRecettes([...recettes.map((r) => enLigne(r)), brouillon]);

    expect((await recipeService.ingredientAligner())('crosne de chine')).toBe('Crosne de Chine');
  });

  it('suit la plus ancienne recette quand deux recettes divergent', async () => {
    const tardive = enLigne({ ...recettes[0], id: '101', extendedIngredients: [{ name: 'ŒUF', measure: '1' }] });
    base.recipe = tableDesRecettes([...recettes.map((r) => enLigne(r)), tardive]);

    expect((await recipeService.ingredientAligner())('oeuf')).toBe('Œuf');
  });
});
