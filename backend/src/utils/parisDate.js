// L'hébergeur tourne en UTC : l'année civile se lit à l'heure de Paris.
const anneeParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' });

export const parisYear = (date = new Date()) => Number(anneeParis.format(new Date(date)));

const heureParis = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' });

export const parisHour = (date = new Date()) => Number(heureParis.format(new Date(date)));

/* Minuit à Paris pour un jour « AAAA-MM-JJ ». L'écart lu à minuit UTC vaut pour
   le minuit parisien du même jour : les changements d'heure tombent à 1 h UTC. */
export function parisMidnight(day) {
  const [annee, mois, jour] = day.split('-').map(Number);
  const minuitUtc = Date.UTC(annee, mois - 1, jour);

  return new Date(minuitUtc - Number(heureParis.format(minuitUtc)) * 3600000);
}

/* « 1er juillet 2026 », jour lu à Paris. toLocaleDateString écrit « 1 juillet ».
   Même règle que dayMonthYearLong côté frontend. */
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const partiesParis = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
});

const lireParis = (value) => Object.fromEntries(
  partiesParis.formatToParts(new Date(value)).map(({ type, value: texte }) => [type, texte])
);

export const parisLongDate = (value) => {
  const parties = lireParis(value);
  const jour = Number(parties.day);
  return `${jour === 1 ? '1er' : jour} ${MOIS[Number(parties.month) - 1]} ${parties.year}`;
};

// « juin 2027 », mois lu à Paris.
export const parisMonthYear = (value) => {
  const parties = lireParis(value);
  return `${MOIS[Number(parties.month) - 1]} ${parties.year}`;
};

const jourParis = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

// « 31/12/2026 », jour lu à Paris.
export const parisNumericDate = (value) => jourParis.format(new Date(value));

// « 2026-12-31 », jour lu à Paris.
export const parisIsoDay = (value = new Date()) => parisNumericDate(value).split('/').reverse().join('-');
