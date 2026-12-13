import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cookingTime } from '../../src/lib/format.js';
import { SEASONAL_VEGETABLES } from '../../src/constants/recipes.js';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../${chemin}`, import.meta.url)), 'utf8');
const pageRecettes = lire('src/app/recettes/page.js').replace(/\s+/g, ' ');

describe('La durée d’une recette', () => {
  it('se dit en minutes jusqu’à une heure', () => {
    expect(cookingTime(15)).toBe('15 min');
    expect(cookingTime(45)).toBe('45 min');
    expect(cookingTime(60)).toBe('60 min');
  });

  it('se dit en heures au-delà, les minutes sur deux chiffres', () => {
    expect(cookingTime(65)).toBe('1 h 05');
    expect(cookingTime(110)).toBe('1 h 50');
    expect(cookingTime(120)).toBe('2 h');
    expect(cookingTime(140)).toBe('2 h 20');
  });

  it('affiche un tiret sans durée lisible', () => {
    expect(cookingTime(undefined)).toBe('—');
    expect(cookingTime(0)).toBe('—');
    expect(cookingTime('30')).toBe('—');
  });
});

describe('Les cartes de /recettes', () => {
  it('montrent la vraie durée et le vrai nombre de parts', () => {
    expect(pageRecettes).toContain('{cookingTime(recipe.readyInMinutes)}');
    expect(pageRecettes).toContain('{recipe.servings} pers.');
    expect(pageRecettes).not.toMatch(/env\. 30 min|2 pers\./);
  });

  it('cherchent le mot du bouton de suggestion, pas l’ancien contenu de la barre', () => {
    expect(pageRecettes).toContain('onClick={() => handleSuggestion(term)}');
    expect(pageRecettes).toContain('const handleSuggestion = (term) => { setQuery(term); runSearch(term); };');
    expect(pageRecettes).toContain("{ label: 'Velouté', query: 'velouté' }");
  });
});

describe('Les pastilles de saison', () => {
  const pastilles = Object.entries(SEASONAL_VEGETABLES)
    .flatMap(([saison, liste]) => liste.map((pastille) => ({ saison, ...pastille })));

  it('n’envoient qu’un mot français, sans traduction anglaise', () => {
    for (const pastille of pastilles) {
      expect(Object.keys(pastille).sort()).toEqual(['icon', 'id', 'name', 'queryFr', 'saison']);
    }
  });

  it('ont toutes leur icône dans public/', () => {
    for (const { icon } of pastilles) {
      expect(existsSync(fileURLToPath(new URL(`../../public${icon}`, import.meta.url))), icon).toBe(true);
    }
  });

  it('ne répètent pas un identifiant dans une même saison', () => {
    for (const liste of Object.values(SEASONAL_VEGETABLES)) {
      const ids = liste.map(({ id }) => id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('Le frontend des recettes', () => {
  it('n’envoie plus queryEn et ne cite plus TheMealDB', () => {
    for (const chemin of [
      'src/lib/api.js',
      'src/app/panier-semaine/page.js',
      'src/app/recettes/page.js',
      'src/app/recettes/[id]/page.js',
      'src/app/recettes/[id]/RecipeDetailClient.js',
      'public/llms.txt',
    ]) {
      const texte = lire(chemin);
      expect(texte, chemin).not.toMatch(/queryEn|mealdb/i);
    }
  });
});
