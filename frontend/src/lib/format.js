/* Formatage des dates et des montants, écrit à la main.
   Intl est proscrit : Node et le navigateur ne choisissent pas les mêmes
   caractères d'espace, et l'écart entre le rendu serveur et le rendu client
   déclenche une erreur d'hydratation. Tables en dur, espaces ordinaires. */

export const DAYS_SHORT = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
export const DAYS_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

export function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function pad(number) {
  return String(number).padStart(2, '0');
}

/* « 14/08/2026 » — colonnes de tableau */
export function numericDate(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/* « 2026-08-19 » — valeur d'un champ <input type="date"> en heure locale. */
export function inputDate(value) {
  const date = toDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/* « 18:15 » — heure locale sans dépendre des espaces ou options d'Intl. */
export function time(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/* « mercredi 19 août 2026 » */
export function longDate(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${DAYS_LONG[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/* « Mercredi 19 août » — titre de carte, sans l'année */
export function longDayMonth(value) {
  const date = toDate(value);
  if (!date) return '—';
  const day = DAYS_LONG[date.getDay()];
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/* « 2 juin », « 1er septembre » — dans une phrase, sans le jour ni l'année */
export function dayMonth(value) {
  const date = toDate(value);
  if (!date) return '—';
  const day = date.getDate();
  return `${day === 1 ? '1er' : day} ${MONTHS[date.getMonth()]}`;
}

/* « 19 août 2026 » — colonnes et méta, mois abrégé */
export function dayMonthYear(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]} ${date.getFullYear()}`;
}

/* « 24 décembre 2026 » — mois en toutes lettres, pour les lignes d'affichage
   et les phrases : un titre de carte ou un texte de confirmation ne gagne rien
   à l'abréviation.

   Le premier du mois s'écrit « 1er » et non « 1 ». Le détail passait inaperçu
   tant que ces dates étaient quelconques ; il ne l'est plus depuis que les
   échéances de chèques tombent toutes au premier, et qu'un adhérent lit
   « à encaisser le 1 juillet » sur chacune de ses lignes. */
export function dayMonthYearLong(value) {
  const date = toDate(value);
  if (!date) return '—';
  const day = date.getDate();
  return `${day === 1 ? '1er' : day} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/* Année civile à Paris, quel que soit le fuseau de la machine. Le 1er janvier
   tombe toujours à l'heure d'hiver, UTC+1 : c'est l'année UTC une heure plus tard. */
export function parisYear(value = new Date()) {
  const date = toDate(value);
  if (!date) return null;
  return new Date(date.getTime() + 3600000).getUTCFullYear();
}

/* Décalage de Paris sur UTC : heure d'été du dernier dimanche de mars au dernier
   dimanche d'octobre, à 1 h UTC. */
function parisOffsetMs(date) {
  const year = date.getUTCFullYear();
  const lastSunday = (month) => {
    const last = new Date(Date.UTC(year, month + 1, 0));
    return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), 1);
  };
  const time = date.getTime();
  return (time >= lastSunday(2) && time < lastSunday(9) ? 2 : 1) * 3600000;
}

/* « septembre 2027 » à Paris : le mois où la ferme encaisse un chèque. */
export function parisMonthYear(value) {
  const date = toDate(value);
  if (!date) return '—';
  const paris = new Date(date.getTime() + parisOffsetMs(date));
  return `${MONTHS[paris.getUTCMonth()]} ${paris.getUTCFullYear()}`;
}

/* Années pleines depuis un mois (1 à 12), comptées à Paris : l'anniversaire
   tombe le 1er du mois, à minuit heure de Paris. */
export function yearsSinceMonth({ year, month }, value = new Date()) {
  const date = toDate(value);
  const paris = new Date(date.getTime() + parisOffsetMs(date));
  const elapsed = paris.getUTCFullYear() - year;
  return paris.getUTCMonth() + 1 < month ? elapsed - 1 : elapsed;
}

/* « 45 min », « 60 min », « 1 h 05 », « 2 h » — durée d'une recette */
export function cookingTime(minutes) {
  if (!Number.isInteger(minutes) || minutes <= 0) return '—';
  if (minutes <= 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${pad(rest)}` : `${minutes / 60} h`;
}

/* « 08/2026 » — ancienneté d'un adhérent */
export function monthYear(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function groupThousands(value) {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/* « 1 240,00 € » */
export function euro(value) {
  const [whole, cents] = Number(value || 0).toFixed(2).split('.');
  return `${groupThousands(whole)},${cents} €`;
}

/* « 48 320 € » — chiffres de synthèse, sans centimes */
export function euroRound(value) {
  return `${groupThousands(String(Math.round(Number(value) || 0)))} €`;
}

/* « 0623456789 » → « 06 23 45 67 89 ». Le serveur range déjà les numéros
   français sous cette forme ; un autre format est affiché tel quel. */
export function phone(value) {
  if (!value) return '—';
  const digits = String(value).replace(/\s+/g, '');
  if (!/^\d{10}$/.test(digits)) return String(value);
  return digits.match(/\d{2}/g).join(' ');
}

export function plural(count, singular, pluralForm) {
  return Math.abs(count) > 1 ? pluralForm : singular;
}
