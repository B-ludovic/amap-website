/* Le tamis du serveur, recopié pour compter en direct : normaliser, aligner,
   compter, refuser les doublons, avec les mêmes messages. Un test compare cette
   copie à backend/src/utils/normalize.js et au schéma de validation. */

const squeeze = (str) => String(str ?? '')
  .normalize('NFC')
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

export const normalizeRecipeText = (str) => {
  const s = squeeze(str);
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const normalizeRecipeMeasure = squeeze;

export const countWords = (str) => String(str ?? '').split(/\s+/).filter(Boolean).length;

export const ingredientKey = (name) => String(name)
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/œ/g, 'oe')
  .replace(/\s+/g, ' ')
  .trim();

// Orthographe établie, tirée des noms connus que sert la route des listes.
export const makeAligner = (knownNames = []) => {
  const known = new Map(knownNames.map((name) => [ingredientKey(name), name]));
  return (name) => known.get(ingredientKey(name)) ?? name;
};

export const photoPath = (id) => `/images/recettes/${id}.webp`;

let compteur = 0;
const uid = () => `ligne-${(compteur += 1)}`;

export const emptyIngredient = () => ({ uid: uid(), name: '', measure: '' });
export const emptyStep = () => ({ uid: uid(), text: '', uses: [] });

export const emptyForm = (limits) => ({
  title: '',
  readyInMinutes: '',
  servings: '',
  category: '',
  area: '',
  ingredients: Array.from({ length: limits.ingredients.min }, emptyIngredient),
  steps: Array.from({ length: limits.steps.min }, emptyStep),
  hasPhoto: false,
});

// Une étape cite ses ingrédients par repère de ligne : renommer un ingrédient ne la décoche pas.
export function toForm(recipe) {
  const ingredients = recipe.extendedIngredients.map(({ name, measure }) => ({ uid: uid(), name, measure }));
  const uidOf = new Map(ingredients.map((ingredient) => [ingredientKey(ingredient.name), ingredient.uid]));

  return {
    title: recipe.title,
    readyInMinutes: String(recipe.readyInMinutes),
    servings: String(recipe.servings),
    category: recipe.category,
    area: recipe.area ?? '',
    ingredients,
    steps: recipe.steps.map(({ text, ingredients: cites }) => ({
      uid: uid(),
      text,
      uses: cites.map((name) => uidOf.get(ingredientKey(name))).filter(Boolean),
    })),
    hasPhoto: recipe.hasPhoto,
  };
}

const toNumber = (value) => (String(value).trim() === '' ? undefined : Number(value));

export function toPayload(form) {
  const names = new Map(form.ingredients.map((ingredient) => [ingredient.uid, ingredient.name]));

  return {
    title: form.title,
    readyInMinutes: toNumber(form.readyInMinutes),
    servings: toNumber(form.servings),
    category: form.category,
    area: form.area || null,
    extendedIngredients: form.ingredients.map(({ name, measure }) => ({ name, measure })),
    steps: form.steps.map(({ text, uses }) => ({ text, ingredients: uses.map((id) => names.get(id)).filter(Boolean) })),
    hasPhoto: form.hasPhoto,
  };
}

export const sameForm = (a, b) => JSON.stringify(toPayload(a)) === JSON.stringify(toPayload(b));

export const moveLine = (list, index, delta) => {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};

// Une étape qui citait la ligne retirée ne la cite plus : toPayload ne trouve plus son nom.
export const removeIngredient = (form, id) => ({
  ...form,
  ingredients: form.ingredients.filter((ingredient) => ingredient.uid !== id),
});

// Le dépassement seul, sur le texte normalisé : ce que montre une ligne d'ingrédient pendant la saisie.
export const overLimit = (texte, { words, chars }, libelle) => {
  if (texte.length > chars) return `${libelle} : ${chars} caractères maximum`;
  if (countWords(texte) > words) return `${libelle} : ${words} mots maximum`;
  return null;
};

const horsLimites = (texte, limite, libelle, requis) => (texte ? overLimit(texte, limite, libelle) : requis);

export function counter(text, { words, chars }) {
  const texte = normalizeRecipeText(text);
  if (texte.length > chars) return { text: `${texte.length} / ${chars} caractères`, over: true };
  const count = countWords(texte);
  return { text: `${count} / ${words} mots`, over: count > words };
}

const entier = (valeur, { min, max }, libelle, requis) => {
  if (String(valeur).trim() === '') return requis;
  const nombre = Number(valeur);
  if (!Number.isInteger(nombre)) return `${libelle} : nombre entier requis`;
  if (nombre < min) return `${libelle} : ${min} minimum`;
  if (nombre > max) return `${libelle} : ${max} maximum`;
  return null;
};

export const ingredientNameKey = (id) => `ingredient-${id}-name`;
export const ingredientMeasureKey = (id) => `ingredient-${id}-measure`;
export const stepKey = (id) => `step-${id}`;

// Chaque défaut sous la clé du champ fautif, dans l'ordre du formulaire.
export function formProblems(form, limits, align = (name) => name) {
  const problems = {};
  const add = (key, message) => {
    if (message && !problems[key]) problems[key] = message;
  };
  const { ingredients: nbIngredients, steps: nbEtapes } = limits;

  add('title', horsLimites(normalizeRecipeText(form.title), limits.title, 'Titre', 'Titre requis'));
  add('readyInMinutes', entier(form.readyInMinutes, limits.minutes, 'Durée (minutes)', 'Durée requise'));
  add('servings', entier(form.servings, limits.servings, 'Parts', 'Nombre de parts requis'));
  add('category', form.category ? null : 'Catégorie requise');
  if (form.ingredients.length < nbIngredients.min || form.ingredients.length > nbIngredients.max) {
    add('ingredients', `De ${nbIngredients.min} à ${nbIngredients.max} ingrédients`);
  }
  if (form.steps.length < nbEtapes.min || form.steps.length > nbEtapes.max) {
    add('steps', `De ${nbEtapes.min} à ${nbEtapes.max} étapes`);
  }

  const listes = new Set();
  form.ingredients.forEach((ingredient, i) => {
    const name = align(normalizeRecipeText(ingredient.name));
    add(ingredientNameKey(ingredient.uid), horsLimites(name, limits.ingredient, `Ingrédient ${i + 1}`, `Ingrédient ${i + 1} : nom requis`));
    add(ingredientMeasureKey(ingredient.uid), horsLimites(normalizeRecipeMeasure(ingredient.measure), limits.measure, `Mesure de l'ingrédient ${i + 1}`, `Ingrédient ${i + 1} : mesure requise`));
    if (name && listes.has(ingredientKey(name))) add(ingredientNameKey(ingredient.uid), `« ${name} » figure deux fois dans les ingrédients`);
    listes.add(ingredientKey(name));
  });

  form.steps.forEach((step, i) => {
    add(stepKey(step.uid), horsLimites(normalizeRecipeText(step.text), limits.step, `Étape ${i + 1}`, `Étape ${i + 1} : texte requis`));
  });

  return problems;
}
