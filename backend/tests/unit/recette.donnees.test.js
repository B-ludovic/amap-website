/* Les recettes versées en base par la migration 20261215220000_recipes_in_database,
   gardées en fixture. Le catalogue se lit dans seed-demo.js comme du texte :
   l'importer viderait la base locale. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (fichier) => readFileSync(new URL(`../../${fichier}`, import.meta.url), 'utf8');

const brut = lire('tests/fixtures/recettes.json');
const recettes = JSON.parse(brut);
const service = lire('src/services/recipe.service.js');
const seed = lire('prisma/seed-demo.js');

const CHAMPS = ['id', 'title', 'image', 'readyInMinutes', 'servings', 'category', 'area', 'steps', 'extendedIngredients', 'sourceUrl'];
const TOUTE_ANNEE = ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];
const NOMS_PROPRES = /\b(Paris|Bruxelles|Milan|Morteau)\b/g;

const deburr = (texte) => String(texte).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe');

const cles = (nom) => {
  const debut = service.indexOf(`const ${nom} = {`);
  const corps = service.slice(debut, service.indexOf('};', debut));
  return new Set([...corps.matchAll(/^\s*(?:'([^']+)'|(\w+)):\s*'[^']*'/gm)].map(m => m[1] || m[2]));
};
const CATEGORIES = cles('MEAL_CATEGORY_FR');
const ORIGINES = cles('MEAL_AREA_FR');

const debutCatalogue = seed.indexOf('const PRODUCTS = [');
const blocCatalogue = seed.slice(debutCatalogue, seed.indexOf('];', debutCatalogue));
const produits = [...blocCatalogue.matchAll(/name:\s*(['"])(.*?)\1,\s*category:\s*'(\w+)',\s*seasons:\s*(\[[^\]]*\]|TOUTE_ANNEE)/gs)]
  .map(m => ({
    nom: m[2],
    categorie: m[3],
    saisons: m[4] === 'TOUTE_ANNEE' ? TOUTE_ANNEE : [...m[4].matchAll(/'(\w+)'/g)].map(s => s[1]),
  }));
const catalogue = new Map(produits.map(p => [p.nom, p]));

const fautives = (regle) => recettes.filter(r => !regle(r)).map(r => `#${r.id}`);
const noms = (r) => r.extendedIngredients.map(i => i.name);

describe('Fichier des recettes', () => {
  it('lit le catalogue et les tables du service en entier', () => {
    expect(produits.length).toBe((blocCatalogue.match(/\bname:/g) || []).length);
    expect(produits.length).toBeGreaterThan(0);
    expect(CATEGORIES.size).toBeGreaterThan(0);
    expect(ORIGINES.size).toBeGreaterThan(0);
  });

  it('chaque recette a ses dix champs, dans l\'ordre', () => {
    expect(fautives(r => Object.keys(r).join() === CHAMPS.join())).toEqual([]);
  });

  it('les id vont de 1 à N sans trou ni doublon, en chaînes que le contrôleur accepte', () => {
    expect(fautives(r => typeof r.id === 'string' && /^[1-9]\d*$/.test(r.id))).toEqual([]);
    const tries = recettes.map(r => Number(r.id)).sort((a, b) => a - b);
    expect(tries).toEqual(recettes.map((_, i) => i + 1));
  });

  it('l\'image vaut null tant que la photo manque, sinon suit le modèle /images/recettes/{id}.webp', () => {
    expect(fautives(r => r.image === null || r.image === `/images/recettes/${r.id}.webp`)).toEqual([]);
  });

  it('la durée et le nombre de parts sont des entiers positifs', () => {
    expect(fautives(r => [r.readyInMinutes, r.servings].every(n => Number.isInteger(n) && n > 0))).toEqual([]);
  });

  it('la catégorie et l\'origine sont connues des tables du service', () => {
    expect(fautives(r => CATEGORIES.has(r.category))).toEqual([]);
    expect(fautives(r => ORIGINES.has(r.area))).toEqual([]);
  });

  it('une recette compte de 3 à 8 étapes', () => {
    expect(fautives(r => r.steps.length >= 3 && r.steps.length <= 8)).toEqual([]);
  });

  it('sourceUrl vaut null', () => {
    expect(fautives(r => r.sourceUrl === null)).toEqual([]);
  });

  it('les étiquettes d\'une étape sont prises dans extendedIngredients, dans le même ordre', () => {
    expect(fautives(r => r.steps.every(({ ingredients }) => {
      const rangs = ingredients.map(n => noms(r).indexOf(n));
      return rangs.every((rang, i) => rang >= 0 && (i === 0 || rang > rangs[i - 1]));
    }))).toEqual([]);
  });

  it('aucun titre en double, aucun ingrédient en double dans une recette', () => {
    const titres = recettes.map(r => deburr(r.title));
    expect(titres.filter((t, i) => titres.indexOf(t) !== i)).toEqual([]);
    expect(fautives(r => new Set(noms(r)).size === noms(r).length)).toEqual([]);
  });

  it('chaque ingrédient a une mesure', () => {
    expect(fautives(r => r.extendedIngredients.every(i => typeof i.measure === 'string' && i.measure.trim()))).toEqual([]);
  });

  it('l\'ail frais se mesure en têtes, pas en gousses', () => {
    expect(fautives(r => r.extendedIngredients.every(i => i.name !== 'Ail frais' || !/gousse/.test(i.measure)))).toEqual([]);
  });

  it('un produit du catalogue porte son nom exact, sans variante', () => {
    const racine = (nom) => deburr(nom).replace(/s$/, '');
    expect(fautives(r => noms(r).every(n => catalogue.has(n) || ![...catalogue.keys()].some(c => racine(c) === racine(n))))).toEqual([]);
  });

  it('les produits de saison d\'une recette ont au moins une saison en commun', () => {
    expect(fautives(r => noms(r)
      .map(n => catalogue.get(n)?.saisons)
      .filter(s => s?.length > 0 && s.length < TOUTE_ANNEE.length)
      .reduce((communes, s) => communes.filter(x => s.includes(x)), TOUTE_ANNEE)
      .length > 0)).toEqual([]);
  });

  it('chaque légume du catalogue a au moins une recette', () => {
    const legumes = produits.filter(p => p.categorie === 'VEGETABLES').map(p => p.nom);
    const cites = new Set(recettes.flatMap(noms));
    expect(legumes.length).toBeGreaterThan(0);
    expect(legumes.filter(l => !cites.has(l))).toEqual([]);
  });

  it('aucune majuscule dans un titre hors noms propres, aucune apostrophe courbe', () => {
    expect(fautives(r => !/[A-ZÀ-Ý]/.test(r.title.slice(1).replace(NOMS_PROPRES, '')))).toEqual([]);
    expect(brut.includes('’')).toBe(false);
  });
});
