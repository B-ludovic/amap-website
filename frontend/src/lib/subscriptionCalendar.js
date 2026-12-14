import { parisYear, plural } from './format';
import { openMethod } from './payments';

/* Ce que le formulaire de demande annonce d'une formule, lu dans
   GET /subscription-requests/calendar. Le serveur décide de l'ouverture, de la
   période, des paniers et du prix ; ici, on ne fait que les écrire. Les dates
   reçues sont des minuits ou des fins d'année à Paris : on n'en lit que l'année. */

export const TYPES = ['ANNUAL', 'DISCOVERY'];
const SIZES = ['SMALL', 'LARGE'];
const PAYMENTS = ['1', '2', '4'];
const METHODS = ['CHEQUE', 'TRANSFER'];

const NAMES = { ANNUAL: 'Abonnement annuel', DISCOVERY: 'Abonnement Découverte (3 mois)' };

/* Les paramètres d'URL sont des entrées comme les autres : une valeur inconnue
   laissait le <select> sur sa première option pendant que le formulaire en
   portait une autre. On ne retient que les valeurs connues. */
const readParam = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

// Lien du courriel de renouvellement : ?type=ANNUAL&size=…&payment=…&method=…
export const readPrefill = (params) => ({
  type: readParam(params.get('type'), TYPES, 'ANNUAL'),
  basketSize: readParam(params.get('size'), SIZES, 'SMALL'),
  paymentType: readParam(params.get('payment'), PAYMENTS, ''),
  paymentMethod: openMethod(readParam(params.get('method'), METHODS, '')),
});

export const isClosed = (offers, type) => offers?.[type]?.open === false;

// Saison de l'annuel qui se vend aujourd'hui : l'année suivante dès décembre.
export const sellingSeason = (offers, now = new Date()) => (
  offers?.ANNUAL?.open ? parisYear(offers.ANNUAL.contractStart) : parisYear(now)
);

// Une formule fermée demandée par le lien cède la place à une formule ouverte.
export function selectableType(requested, offers) {
  if (!isClosed(offers, requested)) return requested;
  return TYPES.find((type) => offers[type]?.open) ?? requested;
}

const closedWindow = (offer) => (offer.type === 'DISCOVERY'
  ? `inscriptions du 1er au 30 septembre ${parisYear(offer.opensAt)}`
  : `ouverture le 1er décembre ${parisYear(offer.opensAt)}`);

export function optionLabel(type, offer) {
  return offer?.open === false ? `${NAMES[type]} — ${closedWindow(offer)}` : NAMES[type];
}

export function offerNotice(offer) {
  if (!offer) return null;

  if (!offer.open) {
    return offer.type === 'DISCOVERY'
      ? `Inscriptions du 1er au 30 septembre ${parisYear(offer.opensAt)}.`
      : `Plus aucune distribution d'ici la fin de l'année. Les adhésions pour l'année prochaine ouvrent le 1er décembre ${parisYear(offer.opensAt)}.`;
  }

  const year = parisYear(offer.contractEnd);

  if (offer.mode === 'PRORATA') {
    const weeks = offer.deliveredWeeks;
    return `Adhésion en cours d'année : ${weeks} ${plural(weeks, 'distribution', 'distributions')} jusqu'au 31 décembre ${year}, au prix proratisé.`;
  }

  return offer.type === 'DISCOVERY'
    ? `Du 1er octobre au 31 décembre ${year}.`
    : `Saison ${year}, du 1er janvier au 31 décembre.`;
}
