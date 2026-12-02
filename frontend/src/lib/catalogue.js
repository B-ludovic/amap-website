// « epinard » retrouve « Épinard » : casse et accents ne comptent pas.
const keyOf = (name) => name.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');

export const notYetOwned = (catalogue, products) => {
  const owned = new Set(products.map((product) => keyOf(product.name)));
  return catalogue.filter((item) => !owned.has(keyOf(item.name)));
};

export const findInCatalogue = (catalogue, name) => {
  const key = keyOf(name);
  return key ? catalogue.find((item) => keyOf(item.name) === key) ?? null : null;
};
