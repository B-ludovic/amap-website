import { prisma } from '../config/database.js';
import { parisIsoDay, parisLongDate } from '../utils/parisDate.js';

const basketInclude = {
  items: {
    include: {
      product: {
        include: {
          producer: {
            select: { id: true, name: true, specialty: true }
          }
        }
      }
    },
    orderBy: { id: 'asc' }
  }
};

export function getIsoWeekParts(date) {
  const utcDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNumber);

  const year = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const weekNumber = Math.ceil((((utcDate - yearStart) / 86400000) + 1) / 7);

  return { year, weekNumber };
}

// Le calendrier décide de la saison, rien ne la règle.
export function getSeasonFromDate(date) {
  const month = date.getMonth() + 1;
  if (month >= 3 && month <= 5) return 'SPRING';
  if (month >= 6 && month <= 8) return 'SUMMER';
  if (month >= 9 && month <= 11) return 'AUTUMN';
  return 'WINTER';
}

// Midi UTC du jour lu à Paris : le jour reste le même quel que soit le fuseau qui le lit.
export function toDistributionDay(value) {
  return new Date(`${parisIsoDay(value)}T12:00:00Z`);
}

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

// « mercredi 18 novembre 2026 »
export function distributionDayLabel(value) {
  return `${JOURS[toDistributionDay(value).getUTCDay()]} ${parisLongDate(value)}`;
}

export function weekOf(distributionDay) {
  return { ...getIsoWeekParts(distributionDay), season: getSeasonFromDate(distributionDay) };
}

// Un seul panier par semaine : celui qui existe est rendu tel quel, publié ou non.
export async function createWeeklyBasketDraft({ distributionDate, notes = null }) {
  const day = toDistributionDay(distributionDate);
  const { year, weekNumber, season } = weekOf(day);
  const where = { year_weekNumber: { year, weekNumber } };

  const existingBasket = await prisma.weeklyBasket.findUnique({ where, include: basketInclude });
  if (existingBasket) return existingBasket;

  try {
    return await prisma.weeklyBasket.create({
      data: { weekNumber, year, distributionDate: day, season, notes, isPublished: false },
      include: basketInclude
    });
  } catch (error) {
    if (error.code !== 'P2002') throw error;

    return prisma.weeklyBasket.findUnique({ where, include: basketInclude });
  }
}
