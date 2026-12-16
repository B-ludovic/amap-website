// Sans casse ni accents : « creme » trouve « Crème brûlée ».
const searchKey = (text) => String(text)
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/œ/g, 'oe');

export const STATUS_FILTERS = [
  { value: '', label: 'Toutes les recettes' },
  { value: 'published', label: 'Publiées' },
  { value: 'draft', label: 'Brouillons' },
];

export function filterRecipes(recipes, { term = '', status = '' } = {}) {
  const key = searchKey(term.trim());

  return recipes.filter((recipe) => (
    (!status || recipe.isPublished === (status === 'published'))
    && (!key || searchKey(recipe.title).includes(key))
  ));
}

export const labelOf = (options, value) => options.find((option) => option.value === value)?.label ?? null;
