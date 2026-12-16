import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getRecipeIcon } from '../../src/constants/productIcons.js';

const lire = (chemin) =>
  readFileSync(fileURLToPath(new URL(`../../${chemin}`, import.meta.url)), 'utf8').replace(/\s+/g, ' ');
const recettes = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../backend/tests/fixtures/recettes.json', import.meta.url)), 'utf8')
);
const recette = (id) => recettes.find((r) => r.id === id);
const avec = (...noms) => ({ extendedIngredients: noms.map((name) => ({ name, measure: '1' })) });

describe('Le pictogramme d’une recette sans photo', () => {
  it('est celui du premier ingrédient de la liste qui en a un', () => {
    expect(getRecipeIcon(avec('Beurre', 'Farine de blé T80', 'Potimarron', 'Carotte'))).toBe('/icons/potimarron.png');
    expect(getRecipeIcon(avec('Carotte', 'Potimarron'))).toBe('/icons/carotte.svg');
  });

  it('manque quand aucun ingrédient n’a de pictogramme, ou sans liste', () => {
    expect(getRecipeIcon(avec('Beurre', 'Sucre roux'))).toBeNull();
    expect(getRecipeIcon({})).toBeNull();
    expect(getRecipeIcon(undefined)).toBeNull();
  });

  it('suit la règle sur le fichier des recettes, n° 10 et 52 comprises', () => {
    expect(getRecipeIcon(recette('1'))).toBe('/icons/asperge.svg');
    expect(getRecipeIcon(recette('10'))).toBe('/icons/ail.svg');
    expect(getRecipeIcon(recette('52'))).toBe('/icons/oignon.svg');
    expect(getRecipeIcon(recette('70'))).toBe('/icons/myrtille.svg');
  });
});

describe('La vignette de recette', () => {
  const composant = lire('src/components/common/RecipeVisual.js');

  it('montre la photo quand la recette en a une, la vignette sinon', () => {
    expect(composant).toContain('if (recipe.image && recipe.image !== failedImage) {');
    expect(composant).toContain('src={recipe.image} alt={recipe.title}');
    expect(composant).toContain('const icon = getRecipeIcon(recipe);');
    expect(composant).toContain('{icon && (');
  });

  it('reprend la vignette quand la photo ne se charge pas, pour cette photo-là seulement', () => {
    expect(composant).toContain("'use client';");
    expect(composant).toContain('onError={() => setFailedImage(recipe.image)}');
  });

  it('cache le pictogramme aux lecteurs d’écran, le titre est déjà à côté', () => {
    expect(composant).toContain('<img className="recipe-visual-icon" src={icon} alt="" aria-hidden="true" />');
  });

  it.each([
    ['src/app/recettes/page.js', '<RecipeVisual recipe={recipe} loading="lazy" />'],
    ['src/app/recettes/[id]/RecipeDetailClient.js', '<RecipeVisual recipe={recipe} />'],
    ['src/app/recettes/[id]/RecipeDetailClient.js', '<RecipeVisual recipe={other} className="recipe-card-image" loading="lazy" />'],
    ['src/app/panier-semaine/page.js', '<RecipeVisual recipe={recipe} className="recipe-card-image" loading="lazy" />'],
  ])('sert sur %s', (chemin, balise) => {
    const page = lire(chemin);
    expect(page).toContain(balise);
    expect(page).not.toMatch(/src=\{(recipe|other)\.image\}/);
  });
});
