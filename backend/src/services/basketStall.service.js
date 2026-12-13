import { prisma } from '../config/database.js';
import { CATALOG_PRODUCER_EMAIL } from '../config/catalogue.js';
import { findAbsentProducerIds } from './producerAbsence.service.js';
import { toDistributionDay, weekOf } from './weeklyBasketGenerator.service.js';

const SEASON_ORDER = ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];

// Les deux saisons qui touchent celle du mercredi, la précédente d'abord.
export function neighbourSeasons(season) {
  const index = SEASON_ORDER.indexOf(season);
  return [SEASON_ORDER[(index + 3) % 4], SEASON_ORDER[(index + 1) % 4]];
}

const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });

// Rien n'est caché : la saison du mercredi, puis ses voisines, puis le reste (sans saison compris).
export function stallGroups(products, season) {
  const neighbours = neighbourSeasons(season);
  const groups = { SEASON: [], NEIGHBOURS: [], REST: [] };

  for (const product of [...products].sort(byName)) {
    if (product.seasons.includes(season)) groups.SEASON.push(product);
    else if (product.seasons.some((value) => neighbours.includes(value))) groups.NEIGHBOURS.push(product);
    else groups.REST.push(product);
  }

  return Object.entries(groups)
    .filter(([, list]) => list.length > 0)
    .map(([kind, list]) => ({ kind, products: list }));
}

export function shapeStall(farms, season) {
  return [...farms].sort(byName).map(({ products, ...farm }) => ({ ...farm, groups: stallGroups(products, season) }));
}

// Une ferme réelle : ni le porteur du catalogue, ni une ferme d'exemple, ni une ferme éteinte.
const REAL_FARM = { isActive: true, isExample: false, email: { not: CATALOG_PRODUCER_EMAIL } };

export async function getBasketStall(basket) {
  const season = basket.season ?? weekOf(toDistributionDay(basket.distributionDate)).season;
  const absentIds = await findAbsentProducerIds(basket.distributionDate);

  const [present, absent] = await Promise.all([
    prisma.producer.findMany({
      where: { ...REAL_FARM, id: { notIn: absentIds } },
      select: {
        id: true,
        name: true,
        products: {
          where: { isActive: true, deletedAt: null, isExample: false },
          select: { id: true, name: true, seasons: true, basketSizes: true }
        }
      }
    }),
    absentIds.length > 0
      ? prisma.producer.findMany({ where: { ...REAL_FARM, id: { in: absentIds } }, select: { name: true } })
      : []
  ]);

  return {
    season,
    neighbours: neighbourSeasons(season),
    farms: shapeStall(present, season),
    absentFarms: absent.map((farm) => farm.name).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
  };
}
