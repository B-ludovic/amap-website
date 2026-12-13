/* TheMealDB et la traduction automatique sont retirés : les recettes se lisent
   dans src/data/recettes.json. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (fichier) => readFileSync(new URL(`../../${fichier}`, import.meta.url), 'utf8');

describe('Retrait de TheMealDB et de la traduction', () => {
  it('le service ne cite ni TheMealDB ni le traducteur', () => {
    const service = lire('src/services/recipe.service.js');

    expect(service).not.toMatch(/themealdb/i);
    expect(service).not.toMatch(/google-translate-api-x|translate\(/);
    expect(service).not.toMatch(/\bfetch\(/);
  });

  it('le contrôleur ne lit plus queryEn', () => {
    expect(lire('src/controllers/recipes.controller.js')).not.toMatch(/queryEn/);
  });

  it('google-translate-api-x n\'est plus une dépendance', () => {
    const { dependencies = {}, devDependencies = {} } = JSON.parse(lire('package.json'));

    expect(Object.keys({ ...dependencies, ...devDependencies })).not.toContain('google-translate-api-x');
  });
});
