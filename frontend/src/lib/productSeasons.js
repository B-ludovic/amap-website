const ORDER = ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];

/* Chaque produit n'apparaît qu'une fois : dans la saison en cours s'il en est,
   sinon dans la prochaine où il revient. */
export function groupBySeason(products, currentSeason) {
  const start = ORDER.indexOf(currentSeason);
  const rotation = ORDER.map((_, offset) => ORDER[(start + offset) % ORDER.length]);
  const groups = rotation.map((season) => ({ season, products: [] }));
  const withoutSeason = { season: null, products: [] };

  for (const product of products) {
    const index = rotation.findIndex((season) => product.seasons.includes(season));
    (index === -1 ? withoutSeason : groups[index]).products.push(product);
  }

  return withoutSeason.products.length ? [...groups, withoutSeason] : groups;
}
