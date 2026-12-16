import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import {
  HttpBadRequestError,
  HttpConflictError,
  HttpNotFoundError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { buildRecipeSchema, RECIPE_LIMITS } from '../utils/validation.schemas.js';
import { ingredientKey } from '../utils/normalize.js';
import { MEAL_CATEGORY_FR, MEAL_AREA_FR } from '../utils/recipeLabels.js';
import recipeService, { MAX_RECIPE_ID } from '../services/recipe.service.js';
import { logAudit } from '../services/audit.service.js';

const photoPath = (id) => `/images/recettes/${id}.webp`;

const CHAMPS = ['title', 'readyInMinutes', 'servings', 'category', 'area', 'extendedIngredients', 'steps', 'image'];

// Même règle que la fiche publique : numéro sans zéro de tête, dans la colonne Int.
const recipeId = (raw) => {
  if (!/^[1-9]\d*$/.test(raw)) throw new HttpBadRequestError('Identifiant de recette invalide');
  const id = Number(raw);
  if (id > MAX_RECIPE_ID) throw new HttpNotFoundError('Recette introuvable');
  return id;
};

// La fiche telle que le formulaire la relit et la renvoie.
const fiche = (recipe) => ({
  id: String(recipe.id),
  title: recipe.title,
  readyInMinutes: recipe.readyInMinutes,
  servings: recipe.servings,
  category: recipe.category,
  area: recipe.area,
  extendedIngredients: recipe.extendedIngredients,
  steps: recipe.steps,
  hasPhoto: recipe.image !== null,
  image: recipe.image,
  isPublished: recipe.isPublished,
  updatedAt: recipe.updatedAt,
});

const lireRecette = async (body) => {
  const parsed = buildRecipeSchema(await recipeService.ingredientAligner()).safeParse(body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  return parsed.data;
};

const titrePris = (title, recette) => new HttpConflictError(
  `Une recette porte déjà ce titre : « ${recette?.title ?? title} »${recette ? ` (n° ${recette.id})` : ''}`
);

// Deux titres qui ne diffèrent que par les accents ou les majuscules désignent la même recette, brouillons compris.
const refuserTitrePris = async (title, saufId = null) => {
  const recettes = await prisma.recipe.findMany({ select: { id: true, title: true } });
  const prise = recettes.find((r) => r.id !== saufId && ingredientKey(r.title) === ingredientKey(title));
  if (prise) throw titrePris(title, prise);
};

// Deux saisies simultanées passent toutes deux le contrôle : l'index unique tranche.
const traduireDoublon = (title) => (erreur) => {
  const champs = (erreur?.meta?.driverAdapterError?.cause?.constraint?.fields ?? []).map((c) => c.replaceAll('"', ''));
  throw erreur?.code === 'P2002' && champs.includes('title') ? titrePris(title) : erreur;
};

// LISTE, BROUILLONS COMPRIS
const getAllRecipes = asyncHandler(async (req, res) => {
  const recipes = await prisma.recipe.findMany({
    orderBy: { id: 'asc' },
    select: { id: true, title: true, category: true, area: true, image: true, isPublished: true, updatedAt: true },
  });

  res.json({
    success: true,
    data: recipes.map(({ id, image, ...recipe }) => ({ id: String(id), ...recipe, hasPhoto: image !== null })),
  });
});

const parLibelle = (table) => Object.entries(table)
  .map(([value, label]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label, 'fr'));

// LISTES DU FORMULAIRE : libellés, noms connus dans leur orthographe établie, plafonds
const getRecipeOptions = asyncHandler(async (req, res) => {
  const noms = [...(await recipeService.ingredientSpellings()).values()];

  res.json({
    success: true,
    data: {
      categories: parLibelle(MEAL_CATEGORY_FR),
      areas: parLibelle(MEAL_AREA_FR),
      ingredients: noms.sort((a, b) => a.localeCompare(b, 'fr')),
      limits: RECIPE_LIMITS,
    },
  });
});

const getRecipe = asyncHandler(async (req, res) => {
  const recipe = await prisma.recipe.findUnique({ where: { id: recipeId(req.params.id) } });
  if (!recipe) throw new HttpNotFoundError('Recette introuvable');

  res.json({ success: true, data: { recipe: fiche(recipe) } });
});

// CRÉER : en brouillon ; le chemin de la photo attend le numéro donné par la base
const createRecipe = asyncHandler(async (req, res) => {
  const { hasPhoto, ...recette } = await lireRecette(req.body);
  await refuserTitrePris(recette.title);

  const recipe = await prisma.$transaction(async (tx) => {
    const creee = await tx.recipe.create({ data: recette });
    return hasPhoto ? tx.recipe.update({ where: { id: creee.id }, data: { image: photoPath(creee.id) } }) : creee;
  }).catch(traduireDoublon(recette.title));

  await logAudit(req, 'CREATE_RECIPE', 'IMPORTANT', { type: 'RECIPE', id: String(recipe.id), label: recipe.title });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Recette créée en brouillon',
    data: { recipe: fiche(recipe) },
  });
});

// MODIFIER : la fiche entière, jamais la publication
const updateRecipe = asyncHandler(async (req, res) => {
  const id = recipeId(req.params.id);
  const avant = await prisma.recipe.findUnique({ where: { id } });
  if (!avant) throw new HttpNotFoundError('Recette introuvable');

  const { hasPhoto, ...recette } = await lireRecette(req.body);
  await refuserTitrePris(recette.title, id);

  const recipe = await prisma.recipe.update({
    where: { id },
    data: { ...recette, image: hasPhoto ? photoPath(id) : null },
  }).catch(traduireDoublon(recette.title));

  const champs = CHAMPS.filter((champ) => JSON.stringify(avant[champ]) !== JSON.stringify(recipe[champ]));
  await logAudit(req, 'UPDATE_RECIPE', 'IMPORTANT', { type: 'RECIPE', id: String(id), label: recipe.title }, {
    champs,
    ...(champs.includes('title') && { ancienTitre: avant.title }),
  });

  res.json({ success: true, message: 'Recette mise à jour', data: { recipe: fiche(recipe) } });
});

// PUBLIER, DÉPUBLIER : la base arbitre entre deux clics
const basculer = (isPublished, action, dejaFait, message) => asyncHandler(async (req, res) => {
  const id = recipeId(req.params.id);
  const { count } = await prisma.recipe.updateMany({ where: { id, isPublished: !isPublished }, data: { isPublished } });

  const recipe = await prisma.recipe.findUnique({ where: { id } });
  if (!recipe) throw new HttpNotFoundError('Recette introuvable');
  if (count === 0) throw new HttpConflictError(dejaFait);

  await logAudit(req, action, 'IMPORTANT', { type: 'RECIPE', id: String(id), label: recipe.title });

  res.json({ success: true, message, data: { recipe: fiche(recipe) } });
});

const publishRecipe = basculer(true, 'PUBLISH_RECIPE', 'Cette recette est déjà publiée', 'Recette publiée');
const unpublishRecipe = basculer(false, 'UNPUBLISH_RECIPE', 'Cette recette n\'est pas publiée', 'Recette dépubliée');

export {
  getAllRecipes,
  getRecipeOptions,
  getRecipe,
  createRecipe,
  updateRecipe,
  publishRecipe,
  unpublishRecipe
};
