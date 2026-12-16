/* Les recettes saisies par l'admin, par le vrai routeur et contre la base de test :
   création en brouillon, fiche, publication, titre unique aux accents près. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import adminRoutes from '../../src/routes/admin.routes.js';
import recipeService from '../../src/services/recipe.service.js';
import { RECIPE_LIMITS } from '../../src/utils/validation.schemas.js';
import { MEAL_AREA_FR } from '../../src/utils/recipeLabels.js';
import { ingredientKey } from '../../src/utils/normalize.js';

const MARQUE = randomUUID().slice(0, 8);

let serveur;
let base;
let admin;
let cookie;
let debut;

async function appel(methode, chemin, body) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

const recette = (title, autres = {}) => ({
  title,
  readyInMinutes: 30,
  servings: 4,
  category: 'Vegetarian',
  area: 'French',
  extendedIngredients: [
    { name: 'pomme  de terre', measure: '500 g' },
    { name: 'Poireau', measure: '2' },
  ],
  steps: [
    { text: 'Épluchez les pommes de terre.', ingredients: ['Pomme de terre'] },
    { text: 'Émincez les poireaux.', ingredients: ['Poireau'] },
    { text: 'Faites cuire le tout.' },
  ],
  ...autres,
});

/* Sans barrière, les envois se sérialisent d'eux-mêmes : chaque contrôle du titre
   voit la création d'avant et l'index unique n'a jamais à trancher. Ici chaque
   contrôle rend son résultat seulement quand tous ont lu. */
function controlesSimultanes(n) {
  const lire = prisma.recipe.findMany.bind(prisma.recipe);
  let arrivees = 0;
  let ouvrir;
  const porte = new Promise((resolve) => { ouvrir = resolve; });
  const garde = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`Barrière : ${arrivees} contrôle(s) sur ${n}`)), 2000).unref();
  });

  return vi.spyOn(prisma.recipe, 'findMany').mockImplementation(async (args) => {
    const resultat = await lire(args);
    if (!args?.select?.title) return resultat;
    arrivees += 1;
    if (arrivees === n) ouvrir();
    await Promise.race([porte, garde]);
    return resultat;
  });
}

const creer = async (title, autres) => (await appel('POST', '/admin/recipes', recette(title, autres))).corps.data.recipe;
const journal = (id, action) => prisma.auditLog.findMany({ where: { adminId: admin.id, targetId: id, action } });
const lignesDeLaMarque = () => prisma.recipe.count({ where: { title: { contains: MARQUE, mode: 'insensitive' } } });

beforeAll(async () => {
  debut = new Date();
  admin = await prisma.user.create({
    data: {
      email: `recettes-${MARQUE}-admin@example.invalid`,
      password: 'inutilise',
      firstName: 'Recettes',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  cookie = `authToken=${jwt.sign({ id: admin.id, tokenVersion: admin.tokenVersion }, process.env.JWT_SECRET)}`;

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/admin', adminRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  // Un titre refusé qu'un défaut laisserait passer ne porte pas la marque.
  await prisma.recipe.deleteMany({ where: { createdAt: { gte: debut } } });
  await prisma.auditLog.deleteMany({ where: { createdAt: { gte: debut }, adminId: admin.id } });
  await prisma.user.deleteMany({ where: { id: admin.id } });
  await prisma.$disconnect();
});

describe('Création d\'une recette par l\'admin', () => {
  it('l\'enregistre en brouillon, passée au tamis, et la consigne au journal', async () => {
    const { statut, corps } = await appel('POST', '/admin/recipes', recette(`  gratin   ${MARQUE} brouillon `));

    expect(statut).toBe(201);
    const { recipe } = corps.data;
    expect(recipe).toMatchObject({ title: `Gratin ${MARQUE} brouillon`, isPublished: false, hasPhoto: false, image: null });
    expect(recipe.extendedIngredients[0].name).toBe('Pomme de terre');
    expect((await prisma.recipe.findUnique({ where: { id: Number(recipe.id) } })).isPublished).toBe(false);
    await expect(recipeService.getRecipeDetails(recipe.id)).rejects.toMatchObject({ statusCode: 404 });

    const [ligne] = await journal(recipe.id, 'CREATE_RECIPE');
    expect(ligne).toMatchObject({ severity: 'IMPORTANT', targetType: 'RECIPE', targetLabel: recipe.title });
  });

  it('écrit le chemin de la photo sous le numéro que la base vient de donner', async () => {
    const recipe = await creer(`Gratin ${MARQUE} en photo`, { hasPhoto: true });

    expect(recipe.image).toBe(`/images/recettes/${recipe.id}.webp`);
    expect(recipe.hasPhoto).toBe(true);
  });

  it('refuse un titre déjà pris aux accents et aux majuscules près, brouillons compris', async () => {
    const origine = await appel('POST', '/admin/recipes', recette('TARTE FINE AUX ASPERGES ET FROMAGE FRAIS'));
    expect(origine.statut).toBe(409);
    expect(origine.corps.error.message).toBe('Une recette porte déjà ce titre : « Tarte fine aux asperges et fromage frais » (n° 1)');

    const brouillon = await creer(`Velouté ${MARQUE} de saison`);
    const avant = await lignesDeLaMarque();
    const jumeau = await appel('POST', '/admin/recipes', recette(`veloute ${MARQUE} DE SAISON`));

    expect(jumeau.statut).toBe(409);
    expect(jumeau.corps.error.message).toBe(`Une recette porte déjà ce titre : « ${brouillon.title} » (n° ${brouillon.id})`);
    expect(await lignesDeLaMarque()).toBe(avant);
  });

  it('laisse passer une seule de plusieurs saisies simultanées du même titre', async () => {
    const titre = `Gratin ${MARQUE} simultané`;
    const barriere = controlesSimultanes(4);
    const reponses = await Promise.all([1, 2, 3, 4].map(() => appel('POST', '/admin/recipes', recette(titre))));
    barriere.mockRestore();

    expect(reponses.map((r) => r.statut).sort()).toEqual([201, 409, 409, 409]);
    expect(reponses.filter((r) => r.statut === 409).map((r) => r.corps.error.message)).toEqual(Array(3).fill(`Une recette porte déjà ce titre : « ${titre} »`));
    expect(await prisma.recipe.count({ where: { title: titre } })).toBe(1);
  });

  it('renvoie le premier défaut du tamis, et un corps absent se lit comme un formulaire vide', async () => {
    const courte = await appel('POST', '/admin/recipes', recette(`Gratin ${MARQUE} trop court`, { steps: [{ text: 'Mélangez.' }, { text: 'Servez.' }] }));
    expect(courte).toMatchObject({ statut: 400, corps: { error: { message: 'De 3 à 8 étapes' } } });

    const vide = await fetch(`${base}/admin/recipes`, { method: 'POST', headers: { cookie } });
    expect({ statut: vide.status, corps: await vide.json() }).toMatchObject({ statut: 400, corps: { error: { message: 'Titre requis' } } });
  });
});

describe('Lecture par l\'admin', () => {
  it('liste toutes les recettes dans l\'ordre des numéros, brouillons compris', async () => {
    // Une ligne modifiée part en fin de table : sans tri, elle passerait après la suivante.
    const brouillon = await creer(`Gratin ${MARQUE} listé`, { hasPhoto: true });
    await creer(`Gratin ${MARQUE} listé ensuite`);
    await appel('PUT', `/admin/recipes/${brouillon.id}`, recette(brouillon.title, { servings: 2, hasPhoto: true }));
    const { statut, corps } = await appel('GET', '/admin/recipes');

    expect(statut).toBe(200);
    const numeros = corps.data.map((r) => Number(r.id));
    expect(numeros).toEqual([...numeros].sort((a, b) => a - b));
    expect(corps.data.find((r) => r.id === brouillon.id)).toMatchObject({ isPublished: false, hasPhoto: true, category: 'Vegetarian' });
  });

  it('rend la fiche brute, clés de catégorie et d\'origine comprises', async () => {
    const { statut, corps } = await appel('GET', '/admin/recipes/1');
    const enBase = await prisma.recipe.findUnique({ where: { id: 1 } });

    expect(statut).toBe(200);
    expect(corps.data.recipe).toMatchObject({
      id: '1',
      title: enBase.title,
      category: enBase.category,
      area: enBase.area,
      steps: enBase.steps,
      extendedIngredients: enBase.extendedIngredients,
      hasPhoto: false,
      isPublished: true,
    });
  });

  it('applique au numéro la règle de la fiche publique', async () => {
    expect((await appel('GET', '/admin/recipes/01')).statut).toBe(400);
    expect((await appel('GET', '/admin/recipes/abc')).statut).toBe(400);
    expect((await appel('GET', '/admin/recipes/2147483648')).statut).toBe(404);
    expect((await appel('GET', '/admin/recipes/2147483647')).statut).toBe(404);
    expect((await appel('PUT', '/admin/recipes/2147483648', recette(`Gratin ${MARQUE} perdu`))).statut).toBe(404);
    expect((await appel('PUT', '/admin/recipes/2147483647', recette(`Gratin ${MARQUE} perdu`))).statut).toBe(404);
    expect((await appel('POST', '/admin/recipes/2147483648/publish')).statut).toBe(404);
    expect((await appel('POST', '/admin/recipes/2147483647/unpublish')).statut).toBe(404);
  });
});

describe('Listes du formulaire', () => {
  const enOrdre = (textes) => [...textes].sort((a, b) => a.localeCompare(b, 'fr'));

  it('sert catégories et origines rangées par libellé, et les plafonds du tamis', async () => {
    const { statut, corps } = await appel('GET', '/admin/recipes/options');

    expect(statut).toBe(200);
    const { categories, areas, limits } = corps.data;
    expect(categories).toContainEqual({ value: 'Vegetarian', label: 'Végétarien' });
    expect(categories.map((c) => c.label)).toEqual(enOrdre(categories.map((c) => c.label)));
    expect(areas).toHaveLength(Object.keys(MEAL_AREA_FR).length);
    expect(areas.map((a) => a.label)).toEqual(enOrdre(areas.map((a) => a.label)));
    expect(limits).toEqual(RECIPE_LIMITS);
  });

  it('sert chaque nom connu une fois, dans son orthographe établie, brouillons compris', async () => {
    const navet = `Navet ${MARQUE}`;
    await creer(`Gratin ${MARQUE} aux listes`, {
      extendedIngredients: [{ name: navet, measure: '2' }, { name: 'Poireau', measure: '2' }],
      steps: [{ text: 'Lavez.' }, { text: 'Coupez.' }, { text: 'Servez.' }],
    });

    const { ingredients } = (await appel('GET', '/admin/recipes/options')).corps.data;

    expect(ingredients).toContain(navet);
    expect(ingredients).toContain('Œuf');
    expect(ingredients).not.toContain('oeuf');
    expect(new Set(ingredients.map(ingredientKey)).size).toBe(ingredients.length);
    expect(ingredients).toEqual(enOrdre(ingredients));
  });
});

describe('Modification par l\'admin', () => {
  it('reprend la fiche telle que le formulaire la relit, sans rien changer', async () => {
    const { id } = await creer(`Gratin ${MARQUE} relu`);
    const { corps: lu } = await appel('GET', `/admin/recipes/${id}`);

    const { statut, corps } = await appel('PUT', `/admin/recipes/${id}`, lu.data.recipe);

    expect(statut).toBe(200);
    expect(corps.data.recipe).toEqual({ ...lu.data.recipe, updatedAt: corps.data.recipe.updatedAt });
    const [ligne] = await journal(id, 'UPDATE_RECIPE');
    expect(ligne.details).toEqual({ champs: [] });
  });

  it('ne touche jamais à la publication, et le journal dit quels champs ont changé', async () => {
    const { id } = await creer(`Gratin ${MARQUE} modifié`);
    const { corps: lu } = await appel('GET', `/admin/recipes/${id}`);

    const brouillon = await appel('PUT', `/admin/recipes/${id}`, { ...lu.data.recipe, servings: 6, hasPhoto: true, isPublished: true });
    expect(brouillon.corps.data.recipe).toMatchObject({ servings: 6, image: `/images/recettes/${id}.webp`, isPublished: false });
    expect((await journal(id, 'UPDATE_RECIPE'))[0].details).toEqual({ champs: ['servings', 'image'] });

    await appel('POST', `/admin/recipes/${id}/publish`);
    const publiee = await appel('PUT', `/admin/recipes/${id}`, { ...lu.data.recipe, isPublished: false });
    expect(publiee.corps.data.recipe).toMatchObject({ hasPhoto: false, image: null, isPublished: true });
  });

  it('garde son propre titre aux accents près, et refuse celui d\'une autre recette', async () => {
    const { id, title } = await creer(`Galette ${MARQUE} de blé`);
    const autre = await creer(`Galette ${MARQUE} de sarrasin`);

    const renommee = await appel('PUT', `/admin/recipes/${id}`, recette(`GALETTE ${MARQUE} DE BLE`));
    expect(renommee.statut).toBe(200);
    const [ligne] = await journal(id, 'UPDATE_RECIPE');
    expect(ligne.details).toMatchObject({ ancienTitre: title });
    expect(ligne.details.champs).toContain('title');

    const prise = await appel('PUT', `/admin/recipes/${id}`, recette(`galette ${MARQUE} de SARRASIN`));
    expect(prise.statut).toBe(409);
    expect(prise.corps.error.message).toBe(`Une recette porte déjà ce titre : « ${autre.title} » (n° ${autre.id})`);
  });
});

describe('Publication par l\'admin', () => {
  it('publie puis dépublie, refuse le geste déjà fait et ne le consigne qu\'une fois', async () => {
    const { id } = await creer(`Gratin ${MARQUE} publié`);

    expect(await appel('POST', `/admin/recipes/${id}/publish`)).toMatchObject({ statut: 200, corps: { data: { recipe: { isPublished: true } } } });
    expect((await recipeService.getRecipeDetails(id)).id).toBe(id);
    expect(await appel('POST', `/admin/recipes/${id}/publish`)).toMatchObject({ statut: 409, corps: { error: { message: 'Cette recette est déjà publiée' } } });

    expect(await appel('POST', `/admin/recipes/${id}/unpublish`)).toMatchObject({ statut: 200, corps: { data: { recipe: { isPublished: false } } } });
    await expect(recipeService.getRecipeDetails(id)).rejects.toMatchObject({ statusCode: 404 });
    expect(await appel('POST', `/admin/recipes/${id}/unpublish`)).toMatchObject({ statut: 409, corps: { error: { message: 'Cette recette n\'est pas publiée' } } });

    expect(await journal(id, 'PUBLISH_RECIPE')).toHaveLength(1);
    expect(await journal(id, 'UNPUBLISH_RECIPE')).toHaveLength(1);
  });

  it('ne publie qu\'une fois quand deux clics arrivent ensemble', async () => {
    const { id } = await creer(`Gratin ${MARQUE} double clic`);
    const reponses = await Promise.all([1, 2, 3].map(() => appel('POST', `/admin/recipes/${id}/publish`)));

    expect(reponses.map((r) => r.statut).sort()).toEqual([200, 409, 409]);
    expect(await journal(id, 'PUBLISH_RECIPE')).toHaveLength(1);
  });
});
