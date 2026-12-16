/* La liste des recettes de l'admin, et leurs gestes au Journal d'audit. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STATUS_FILTERS, filterRecipes, labelOf } from '../../src/lib/recipeAdmin.js';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../${chemin}`, import.meta.url)), 'utf8');

const RECETTES = [
  { id: '1', title: 'Crème brûlée', isPublished: true },
  { id: '2', title: 'Œufs cocotte', isPublished: false },
  { id: '3', title: 'Gratin de crèmes', isPublished: false },
];
const titres = (recettes) => recettes.map((r) => r.title);

describe('Filtre de la liste des recettes', () => {
  it('cherche dans le titre sans casse ni accents, œ compris', () => {
    expect(titres(filterRecipes(RECETTES, { term: ' CREME ' }))).toEqual(['Crème brûlée', 'Gratin de crèmes']);
    expect(titres(filterRecipes(RECETTES, { term: 'oeufs' }))).toEqual(['Œufs cocotte']);
  });

  it('trie par statut, et croise le statut avec la recherche', () => {
    expect(titres(filterRecipes(RECETTES, { status: 'published' }))).toEqual(['Crème brûlée']);
    expect(titres(filterRecipes(RECETTES, { status: 'draft' }))).toEqual(['Œufs cocotte', 'Gratin de crèmes']);
    expect(titres(filterRecipes(RECETTES, { term: 'creme', status: 'draft' }))).toEqual(['Gratin de crèmes']);
    expect(filterRecipes(RECETTES)).toEqual(RECETTES);
  });

  it('propose chaque statut que le filtre sait lire', () => {
    expect(STATUS_FILTERS.map((f) => f.value)).toEqual(['', 'published', 'draft']);
  });

  it('nomme une catégorie par son libellé, rien pour un code inconnu', () => {
    const categories = [{ value: 'Vegetarian', label: 'Végétarien' }];
    expect(labelOf(categories, 'Vegetarian')).toBe('Végétarien');
    expect(labelOf(categories, 'Inconnue')).toBeNull();
  });
});

describe('Écran /admin/recettes', () => {
  const page = lire('src/app/admin/recettes/page.js');
  const client = lire('src/lib/api.js');

  it('lit la liste et les libellés par les routes admin', () => {
    expect(page).toContain('api.admin.recipes.getAll()');
    expect(page).toContain('api.admin.recipes.getOptions()');
    expect(client).toContain("fetchAPI('/admin/recipes', {");
    expect(client).toContain("fetchAPI('/admin/recipes/options', {");
  });

  it('montre le statut et la photo de chaque recette', () => {
    expect(page).toContain("{recipe.isPublished ? 'Publiée' : 'Brouillon'}");
    expect(page).toContain("{recipe.hasPhoto ? 'Photo en ligne' : 'Sans photo'}");
  });
});

describe('Gestes sur les recettes au Journal d\'audit', () => {
  const journal = lire('src/app/admin/journal/page.js');
  const schema = readFileSync(fileURLToPath(new URL('../../../backend/prisma/schema.prisma', import.meta.url)), 'utf8');
  const actions = schema.match(/enum AuditAction \{([^}]*)\}/)[1].match(/\b[A-Z_]*RECIPE\b/g);

  it('a un libellé pour chaque action du schéma', () => {
    expect(actions).toEqual(['CREATE_RECIPE', 'UPDATE_RECIPE', 'PUBLISH_RECIPE', 'UNPUBLISH_RECIPE']);
    for (const action of actions) expect(journal).toContain(`  ${action}:`);
  });

  it('les nomme comme les gestes sur les contrats', () => {
    expect(journal).toContain("CREATE_RECIPE:                     'Recette créée'");
    expect(journal).toContain("UPDATE_RECIPE:                     'Recette modifiée'");
    expect(journal).toContain("PUBLISH_RECIPE:                    'Recette publiée'");
    expect(journal).toContain("UNPUBLISH_RECIPE:                  'Recette dépubliée'");
  });
});
