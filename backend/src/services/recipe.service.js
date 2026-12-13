import { readFileSync } from 'node:fs';
import translate from 'google-translate-api-x';
import { safeMessage } from '../utils/safeMessage.js';
import { HttpNotFoundError } from '../utils/httpErrors.js';

const RECIPES = JSON.parse(readFileSync(new URL('../data/recettes.json', import.meta.url), 'utf8'));
const RECIPES_BY_ID = new Map(RECIPES.map(recipe => [recipe.id, recipe]));

const THEMEALDB_BASE_URL = 'https://www.themealdb.com/api/json/v1/1';

// Petits mots qu'une recherche ignore, écrits sans accent
const SEARCH_STOP_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'en', 'et', 'un', 'une']);

// Dictionnaire de secours pour les faux amis courants (légumes, fruits, etc.)
const TRANSLATION_OVERRIDES = {
    'lentille': 'lentil',
    'courgette': 'zucchini',
    'aubergine': 'eggplant',
    'chou': 'cabbage',
    'chou-fleur': 'cauliflower',
    'champignon': 'mushroom',
    'poireau': 'leek',
    'navet': 'turnip',
    'panais': 'parsnip',
    'betterave': 'beetroot',
    'haricot': 'bean',
    'petit pois': 'pea',
    'poivron': 'bell pepper',
    'oignon': 'onion',
    'ail': 'garlic',
    'echalote': 'shallot',
    'épinard': 'spinach',
    'bette': 'chard',
    'radis': 'radish',
    'concombre': 'cucumber',
    'potiron': 'pumpkin',
    'courge': 'squash',
    'fenouil': 'fennel',
    'artichaut': 'artichoke',
    'asperge': 'asparagus',
    'endive': 'endive',
    'maïs': 'corn',
};

// TheMealDB ne renvoie ni temps de préparation ni nombre de parts : les seules
// métadonnées réelles sont la catégorie et l'origine du plat. Elles sont
// traduites par table pour rester déterministes (pas d'appel réseau).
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

// TheMealDB déclare près de 200 origines : seules les plus courantes sont
// traduites, les autres ne sont simplement pas affichées.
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

    // Liste des ingrédients bruts (anglais) d'un plat, en minuscules
    rawIngredientNames(meal) {
        const names = [];
        for (let i = 1; i <= 20; i++) {
            const ingredient = meal[`strIngredient${i}`];
            if (ingredient && ingredient.trim()) {
                names.push(ingredient.trim().toLowerCase());
            }
        }
        return names;
    }

    // Normaliser un terme de recherche (enlever les pluriels, nettoyer)
    normalizeSearchTerm(term) {
        if (!term) return term;

        let normalized = term.trim().toLowerCase();

        // Enlever le 's' final pour le pluriel français (courgettes -> courgette)
        if (normalized.endsWith('s') && normalized.length > 3) {
            normalized = normalized.slice(0, -1);
        }

        // Enlever 'x' final pour certains pluriels (poireaux -> poireau)
        if (normalized.endsWith('x') && normalized.length > 3) {
            normalized = normalized.slice(0, -1);
        }

        return normalized;
    }

    // Normaliser un terme anglais après traduction (enlever les pluriels anglais)
    normalizeEnglishTerm(term) {
        if (!term) return term;
        let normalized = term.trim().toLowerCase();
        // Enlever le 's' final (lentils -> lentil, carrots -> carrot)
        if (normalized.endsWith('s') && normalized.length > 3) {
            normalized = normalized.slice(0, -1);
        }
        return normalized;
    }

    // Traduire un terme français en anglais avec dictionnaire de secours
    async translateIngredient(frenchTerm) {
        const normalized = this.normalizeSearchTerm(frenchTerm);

        // Vérifier le dictionnaire de secours en premier
        if (TRANSLATION_OVERRIDES[normalized]) {
            if (process.env.NODE_ENV !== 'production') {
                console.log(`[Recettes] Dictionnaire: "${frenchTerm}" → "${TRANSLATION_OVERRIDES[normalized]}"`);
            }
            return TRANSLATION_OVERRIDES[normalized];
        }

        try {
            const result = await translate(normalized, { to: 'en' });
            const translated = this.normalizeEnglishTerm(result.text);
            if (process.env.NODE_ENV !== 'production') {
                console.log(`[Recettes] Traduction: "${frenchTerm}" → "${translated}"`);
            }
            return translated;
        } catch (error) {
            console.error(`Erreur traduction ingredient : ${safeMessage(error)}`);
            return normalized;
        }
    }

    // Traduire un texte en français

    async translateToFrench(text, onFailure) {
        if (!text) return text;
        try {
            const result = await translate(text, { to: 'fr' });
            return result.text;
        } catch (error) {
            console.error(`Erreur traduction : ${safeMessage(error)}`);
            onFailure?.();
            return text;
        }
    }

    // Extraire les ingrédients d'une recette TheMealDB

    extractIngredients(meal) {
        const ingredients = [];
        for (let i = 1; i <= 20; i++) {
            const ingredient = meal[`strIngredient${i}`];
            const measure = meal[`strMeasure${i}`];

            if (ingredient && ingredient.trim()) {
                ingredients.push({
                    name: ingredient,
                    measure: measure || ''
                });
            }
        }
        return ingredients;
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
            id: recipe.id,
            title: recipe.title,
            image: recipe.image,
            readyInMinutes: recipe.readyInMinutes,
            servings: recipe.servings,
            ...this.mealMeta(recipe)
        };
    }

    // Tous les mots dans le titre ou les ingrédients ; un titre qui les porte tous passe devant
    searchRecipes(query, number = 12) {
        const words = this.searchWords(query);
        if (words.length === 0) return [];

        const byTitle = [];
        const byIngredients = [];
        for (const recipe of RECIPES) {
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
    getRecipeDetails(recipeId) {
        const recipe = RECIPES_BY_ID.get(recipeId);
        if (!recipe) throw new HttpNotFoundError('Recette introuvable');

        const instructions = recipe.steps.map(step => step.text).join('\n\n');

        return {
            id: recipe.id,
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

    // Chercher des recettes par ingrédient principal (recettes françaises en priorité)

    async findByIngredients(ingredients, number = 6, preTranslatedEn = null) {
        try {
            const mainIngredient = ingredients[0];

            // Traduire l'ingrédient en anglais pour TheMealDB (ou utiliser la valeur pré-traduite)
            const englishIngredient = preTranslatedEn ?? await this.translateIngredient(mainIngredient);

            // Double requête en parallèle : par ingrédient ET recettes françaises
            const [ingredientResponse, frenchResponse] = await Promise.all([
                fetch(`${THEMEALDB_BASE_URL}/filter.php?i=${encodeURIComponent(englishIngredient)}`),
                fetch(`${THEMEALDB_BASE_URL}/filter.php?a=French`)
            ]);

            if (!ingredientResponse.ok) {
                throw new Error(`TheMealDB API error: ${ingredientResponse.status}`);
            }

            const ingredientData = await ingredientResponse.json();
            const ingredientMeals = ingredientData.meals || [];

            if (ingredientMeals.length === 0) {
                return [];
            }

            // Construire le set des IDs français
            const frenchIds = new Set();
            if (frenchResponse.ok) {
                const frenchData = await frenchResponse.json();
                for (const meal of (frenchData.meals || [])) {
                    frenchIds.add(meal.idMeal);
                }
            }

            // Recettes françaises avec cet ingrédient en premier, puis les autres
            const frenchMatches = ingredientMeals.filter(m => frenchIds.has(m.idMeal));
            const otherMatches = ingredientMeals.filter(m => !frenchIds.has(m.idMeal));
            const prioritized = [...frenchMatches, ...otherMatches].slice(0, number);

            // filter.php ne renvoie que l'id, le titre et la vignette : catégorie,
            // origine et liste d'ingrédients demandent une fiche complète par recette.
            const lookups = await Promise.all(
                prioritized.map(meal => this.lookupMeal(meal.idMeal))
            );

            // Termes anglais de tous les ingrédients demandés, pour savoir
            // lesquels apparaissent réellement dans chaque recette
            const asked = await this.translateAskedIngredients(
                ingredients, mainIngredient, preTranslatedEn ?? null
            );

            const recipes = await Promise.all(
                prioritized.map(async (meal, index) => {
                    const full = lookups[index];
                    const translatedTitle = await this.translateToFrench(meal.strMeal);
                    const meta = full ? this.mealMeta({ category: full.strCategory, area: full.strArea }) : {};
                    const names = full ? this.rawIngredientNames(full) : [];

                    return {
                        id: meal.idMeal,
                        title: translatedTitle,
                        image: meal.strMealThumb,
                        usedIngredientCount: 1,
                        readyInMinutes: 30,
                        servings: 4,
                        ...meta,
                        matchedIngredients: asked
                            .filter(a => names.some(n => n.includes(a.en)))
                            .map(a => a.fr)
                    };
                })
            );

            return recipes;
        } catch (error) {
            console.error(`Erreur findByIngredients : ${safeMessage(error)}`);
            throw error;
        }
    }

    // Fiche complète d'un plat ; renvoie null plutôt que d'interrompre la recherche
    async lookupMeal(mealId) {
        try {
            const response = await fetch(`${THEMEALDB_BASE_URL}/lookup.php?i=${encodeURIComponent(mealId)}`);
            if (!response.ok) return null;
            const data = await response.json();
            return data.meals?.[0] || null;
        } catch (error) {
            console.error(`Erreur lookupMeal : ${safeMessage(error)}`);
            return null;
        }
    }

    // Couples { fr, en } des ingrédients recherchés, dédoublonnés
    async translateAskedIngredients(ingredients, mainIngredient, preTranslatedEn) {
        const unique = [...new Set(ingredients.filter(Boolean))];
        return Promise.all(
            unique.map(async (fr) => ({
                fr,
                en: (fr === mainIngredient && preTranslatedEn)
                    ? preTranslatedEn.toLowerCase()
                    : (await this.translateIngredient(fr)).toLowerCase()
            }))
        );
    }

    // Obtenir des suggestions de recettes pour un panier hebdomadaire

    async getSuggestionsForWeeklyBasket(weeklyBasketItems) {
        // Un item du panier peut être libre (customProductName) et n'avoir aucun produit
        const ingredients = weeklyBasketItems
            .map(item => item.product?.name || item.customProductName)
            .filter(Boolean);

        if (ingredients.length === 0) return [];

        const recipes = await this.findByIngredients(ingredients, 6);
        return recipes;
    }
}

export default new RecipeService();