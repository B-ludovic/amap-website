import { getUtcDayBounds } from './closurePeriod.js';
import { parisMidnight } from './parisDate.js';
import { DELIVERED_WEEKS } from './subscriptionPricing.js';

/* Calendrier des adhésions, lu au jour civil de Paris. L'annuel couvre l'année
   civile : demandé en décembre, il vaut pour l'année suivante au plein tarif ;
   le reste de l'année, c'est un prorata jusqu'au 31 décembre. La Découverte se
   demande en septembre, pour octobre → décembre. */

const DISTRIBUTION_WEEKDAY = 3;
const DAY_MS = 86400000;

const partiesParis = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

// Jour civil de Paris, porté par minuit UTC pour compter en jours entiers.
function parisDay(date) {
  const { year, month, day } = Object.fromEntries(
    partiesParis.formatToParts(new Date(date))
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)])
  );

  return new Date(Date.UTC(year, month - 1, day));
}

const startOfParisDay = (day) => parisMidnight(day.toISOString().slice(0, 10));

// 31 décembre à 23:59:59,999, heure de Paris.
const endOfParisYear = (year) => new Date(parisMidnight(`${year + 1}-01-01`).getTime() - 1);

function firstWednesdayAfter(day) {
  const offset = (DISTRIBUTION_WEEKDAY - day.getUTCDay() + 7) % 7 || 7;
  return new Date(day.getTime() + offset * DAY_MS);
}

const isClosed = (day, closures) => closures.some((closure) => (
  getUtcDayBounds(closure.startDate).start <= day && day <= getUtcDayBounds(closure.endDate).start
));

function openWednesdays(first, year, closures) {
  const lastDay = new Date(Date.UTC(year, 11, 31));
  let count = 0;

  for (let day = first; day <= lastDay; day = new Date(day.getTime() + 7 * DAY_MS)) {
    if (!isClosed(day, closures)) count += 1;
  }

  return count;
}

function annualOffer(today, closures) {
  const year = today.getUTCFullYear();

  if (today.getUTCMonth() === 11) {
    return {
      open: true,
      mode: 'FULL',
      contractStart: parisMidnight(`${year + 1}-01-01`),
      contractEnd: endOfParisYear(year + 1),
      deliveredWeeks: DELIVERED_WEEKS.ANNUAL,
    };
  }

  const first = firstWednesdayAfter(today);
  // Plafond : une année à 53 mercredis ne doit pas coûter plus que l'année pleine.
  const deliveredWeeks = Math.min(DELIVERED_WEEKS.ANNUAL, openWednesdays(first, year, closures));

  if (deliveredWeeks === 0) {
    return { open: false, opensAt: parisMidnight(`${year}-12-01`) };
  }

  return {
    open: true,
    mode: 'PRORATA',
    contractStart: startOfParisDay(first),
    contractEnd: endOfParisYear(year),
    deliveredWeeks,
  };
}

function discoveryOffer(today) {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();

  if (month === 8) {
    return {
      open: true,
      mode: 'FULL',
      contractStart: parisMidnight(`${year}-10-01`),
      contractEnd: endOfParisYear(year),
      deliveredWeeks: DELIVERED_WEEKS.DISCOVERY,
    };
  }

  return { open: false, opensAt: parisMidnight(`${month < 8 ? year : year + 1}-09-01`) };
}

/* Ce que vaut une demande envoyée à `sentAt`. `closures` : les fermetures déjà
   déclarées, déduites du prorata. Une formule fermée ne porte que `opensAt`. */
export function subscriptionOffer(type, sentAt = new Date(), closures = []) {
  const today = parisDay(sentAt);

  if (type === 'ANNUAL') return { type, ...annualOffer(today, closures) };
  if (type === 'DISCOVERY') return { type, ...discoveryOffer(today) };

  throw new RangeError(`Formule inconnue : ${type}`);
}
