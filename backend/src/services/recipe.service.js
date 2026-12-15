import { prisma } from '../config/database.js';
import { HttpNotFoundError } from '../utils/httpErrors.js';

// Plafond de la colonne Int : au-delà, Prisma rejette la requête au lieu de ne rien trouver.
const MAX_RECIPE_ID = 2147483647;

// Les champs d'une liste de résultats : les étapes restent en base.
const LIST_FIELDS = {
    id: true,
    title: true,
    image: true,
    readyInMinutes: true,
    servings: true,
    category: true,
    area: true,
    extendedIngredients: true,
};

// Petits mots qu'une recherche ignore, écrits sans accent
const SEARCH_STOP_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'en', 'et', 'un', 'une']);

// Catégories et origines s'écrivent en anglais dans recettes.json ; l'écran les affiche en français.
const MEAL_CATEGORY_FR = {
    Beef: 'Bœuf',
    Breakfast: 'Petit-déjeuner',
    Chicken: 'Poulet',
    Dessert: 'Dessert',
    Goat: 'Chèvre',
    Lamb: 'Agneau',
    Miscellaneous: 'Plat varié',
    Pasta: 'Pâtes',
    Pork: 'Porc',
    Seafood: 'Produits de la mer',
    Side: 'Accompagnement',
    Starter: 'Entrée',
    Vegan: 'Végétalien',
    Vegetarian: 'Végétarien',
};

// Une origine absente de la table n'est pas affichée.
const MEAL_AREA_FR = {
    Algerian: 'Algérienne',
    American: 'Américaine',
    Argentine: 'Argentine',
    Australian: 'Australienne',
    Austrian: 'Autrichienne',
    Belgian: 'Belge',
    Brazilian: 'Brésilienne',
    British: 'Britannique',
    Canadian: 'Canadienne',
    Chilean: 'Chilienne',
    Chinese: 'Chinoise',
    Colombian: 'Colombienne',
    Croatian: 'Croate',
    Cuban: 'Cubaine',
    Czech: 'Tchèque',
    Danish: 'Danoise',
    Dutch: 'Néerlandaise',
    Egyptian: 'Égyptienne',
    Filipino: 'Philippine',
    Finnish: 'Finlandaise',
    French: 'Française',
    German: 'Allemande',
    Greek: 'Grecque',
    Hungarian: 'Hongroise',
    Indian: 'Indienne',
    Indonesian: 'Indonésienne',
    Iranian: 'Iranienne',
    Irish: 'Irlandaise',
    Israeli: 'Israélienne',
    Italian: 'Italienne',
    Jamaican: 'Jamaïcaine',
    Japanese: 'Japonaise',
    Kenyan: 'Kényane',
    Lebanese: 'Libanaise',
    Malaysian: 'Malaisienne',
    Mexican: 'Mexicaine',
    Moroccan: 'Marocaine',
    Norwegian: 'Norvégienne',
    Peruvian: 'Péruvienne',
    Polish: 'Polonaise',
    Portuguese: 'Portugaise',
    Romanian: 'Roumaine',
    Russian: 'Russe',
    Senegalese: 'Sénégalaise',
    Serbian: 'Serbe',
    Singaporean: 'Singapourienne',
    'South African': 'Sud-africaine',
    'South Korean': 'Coréenne',
    Spanish: 'Espagnole',
    Swedish: 'Suédoise',
    Swiss: 'Suisse',
    Syrian: 'Syrienne',
    Taiwanese: 'Taïwanaise',
    Thai: 'Thaïlandaise',
    Tunisian: 'Tunisienne',
    Turkish: 'Turque',
    Ukrainian: 'Ukrainienne',
    Uruguayan: 'Uruguayenne',
    Venezuelan: 'Vénézuélienne',
    Vietnamese: 'Vietnamienne',
};

const VEGETARIAN_CATEGORIES = ['Vegetarian', 'Vegan'];

class RecipeService {
    // Par ordre de numéro : à égalité, les résultats gardent cet ordre.
    publishedRecipes() {
        return prisma.recipe.findMany({ where: { isPublished: true }, orderBy: { id: 'asc' }, select: LIST_FIELDS });
    }

    // Métadonnées affichables d'un plat : catégorie et origine traduites
    mealMeta({ category, area }) {
        return {
            category: category || null,
            categoryLabel: MEAL_CATEGORY_FR[category] || category || null,
            area: area || null,
            areaLabel: MEAL_AREA_FR[area] || null,
            isVegetarian: VEGETARIAN_CATEGORIES.includes(category),
            isVegan: category === 'Vegan',
        };
    }

    deburr(value) {
        return String(value)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/œ/g, 'oe');
    }

    // Accroche courte : on s'arrête à une fin de phrase, jamais au milieu d'un mot
    buildSummary(text, max = 220) {
        const flat = String(text).replace(/\s+/g, ' ').trim();
        if (flat.length <= max) return flat;

        const cut = flat.slice(0, max);
        const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
        if (lastStop > max * 0.5) return cut.slice(0, lastStop + 1);

        const lastSpace = cut.lastIndexOf(' ');
        return `${cut.slice(0, lastSpace > 0 ? lastSpace : max)}…`;
    }

    // Mots utiles d'une requête, sans accent ni marque du pluriel
    searchWords(query) {
        return this.deburr(query)
            .split(/[^a-z0-9]+/)
            .filter(word => word && !SEARCH_STOP_WORDS.has(word))
            .map(word => (word.length > 3 ? word.replace(/[sx]$/, '') : word));
    }

    // Mot entier, pluriel en s ou x toléré : « pois » ne se lit pas dans « poivre »
    containsWord(text, word) {
        return new RegExp(`(^|[^a-z0-9])${word}[sx]?([^a-z0-9]|$)`).test(this.deburr(text));
    }

    // Une recette telle qu'elle apparaît dans une liste de résultats
    listItem(recipe) {
        return {
            id: String(recipe.id),
            title: recipe.title,
            image: recipe.image,
            readyInMinutes: recipe.readyInMinutes,
            servings: recipe.servings,
            extendedIngredients: recipe.extendedIngredients,
            ...this.mealMeta(recipe)
        };
    }

    // Tous les mots dans le titre ou les ingrédients ; un titre qui les porte tous passe devant
    async searchRecipes(query, number = 12) {
        const words = this.searchWords(query);
        if (words.length === 0) return [];

        const byTitle = [];
        const byIngredients = [];
        for (const recipe of await this.publishedRecipes()) {
            const ingredients = recipe.extendedIngredients.map(({ name }) => name).join(' | ');
            if (words.every(word => this.containsWord(recipe.title, word))) {
                byTitle.push(recipe);
            } else if (words.every(word => this.containsWord(`${recipe.title} | ${ingredients}`, word))) {
                byIngredients.push(recipe);
            }
        }

        return [...byTitle, ...byIngredients].slice(0, number).map(recipe => this.listItem(recipe));
    }

    // Fiche complète : instructions, résumé, libellés et badges se calculent à la lecture
    async getRecipeDetails(recipeId) {
        const id = Number(recipeId);
        const recipe = id <= MAX_RECIPE_ID
            ? await prisma.recipe.findUnique({ where: { id, isPublished: true } })
            : null;
        if (!recipe) throw new HttpNotFoundError('Recette introuvable');

        const instructions = recipe.steps.map(step => step.text).join('\n\n');

        return {
            id: String(recipe.id),
            title: recipe.title,
            image: recipe.image,
            readyInMinutes: recipe.readyInMinutes,
            servings: recipe.servings,
            instructions,
            steps: recipe.steps,
            extendedIngredients: recipe.extendedIngredients,
            sourceUrl: recipe.sourceUrl,
            summary: this.buildSummary(instructions),
            ...this.mealMeta(recipe)
        };
    }

    // Nom exact s'il figure dans les recettes (« Pomme » ne prend pas « Pomme de terre »), sinon tous ses mots dans un même ingrédient
    ingredientMatcher(name, knownKeys) {
        const key = this.ingredientKey(name);
        if (knownKeys.has(key)) return ingredient => this.ingredientKey(ingredient) === key;

        const words = this.searchWords(name);
        if (words.length === 0) return () => false;
        return ingredient => words.every(word => this.containsWord(ingredient, word));
    }

    ingredientKey(name) {
        return this.deburr(name).replace(/\s+/g, ' ').trim();
    }

    // Les recettes qui utilisent le plus de produits demandés ; à égalité, l'ordre des numéros
    async findByIngredients(ingredients, number = 6) {
        const recipes = await this.publishedRecipes();
        const knownKeys = new Set(recipes.flatMap(recipe => recipe.extendedIngredients.map(({ name }) => this.ingredientKey(name))));

        const asked = [];
        for (const name of ingredients.filter(Boolean)) {
            if (!asked.some(other => this.ingredientKey(other.name) === this.ingredientKey(name))) {
                asked.push({ name, matches: this.ingredientMatcher(name, knownKeys) });
            }
        }

        return recipes
            .map(recipe => ({
                recipe,
                matchedIngredients: asked
                    .filter(({ matches }) => recipe.extendedIngredients.some(({ name }) => matches(name)))
                    .map(({ name }) => name),
            }))
            .filter(({ matchedIngredients }) => matchedIngredients.length > 0)
            .sort((a, b) => b.matchedIngredients.length - a.matchedIngredients.length)
            .slice(0, number)
            .map(({ recipe, matchedIngredients }) => {
                const { id, title, image, ...rest } = this.listItem(recipe);
                return { id, title, image, usedIngredientCount: matchedIngredients.length, ...rest, matchedIngredients };
            });
    }

    // Obtenir des suggestions de recettes pour un panier hebdomadaire

    async getSuggestionsForWeeklyBasket(weeklyBasketItems) {
        // Un item du panier peut être libre (customProductName) et n'avoir aucun produit
        const ingredients = weeklyBasketItems
            .map(item => item.product?.name || item.customProductName)
            .filter(Boolean);

        return this.findByIngredients(ingredients, 6);
    }
}

export default new RecipeService();