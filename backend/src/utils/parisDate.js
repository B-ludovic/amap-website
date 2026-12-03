// L'hébergeur tourne en UTC : l'année civile se lit à l'heure de Paris.
const anneeParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' });

export const parisYear = (date = new Date()) => Number(anneeParis.format(new Date(date)));

const heureParis = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' });

/* Minuit à Paris pour un jour « AAAA-MM-JJ ». L'écart lu à minuit UTC vaut pour
   le minuit parisien du même jour : les changements d'heure tombent à 1 h UTC. */
export function parisMidnight(day) {
  const [annee, mois, jour] = day.split('-').map(Number);
  const minuitUtc = Date.UTC(annee, mois - 1, jour);

  return new Date(minuitUtc - Number(heureParis.format(minuitUtc)) * 3600000);
}
