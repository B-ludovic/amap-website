import { prisma } from '../config/database.js';
import { parisIsoDay, parisMidnight } from '../utils/parisDate.js';

// Messages qu'un inconnu, sans session, fait partir vers l'adresse de son choix.
export const KINDS_PUBLICS = ['EMAIL_VERIFICATION', 'ACCOUNT_ALREADY_EXISTS', 'PASSWORD_RESET', 'PRODUCER_INQUIRY_CONFIRMATION'];

const DELAI_MS = 60 * 60 * 1000;
const PLAFOND_PAR_DEFAUT = 100;

let jourSignale = null;

const plafondDuJour = () => Number(process.env.PUBLIC_EMAIL_DAILY_CAP) || PLAFOND_PAR_DEFAUT;
const envoye = { status: 'SENT' };

export const envoyeDansLHeure = async (to, kind) => (
  await prisma.emailLog.count({ where: { ...envoye, to, kind, sentAt: { gte: new Date(Date.now() - DELAI_MS) } } })
) > 0;

/* Vrai quand le message ne doit pas partir : même type déjà envoyé à cette
   adresse dans l'heure, ou plafond du jour (heure de Paris) atteint pour ces
   types. À appeler avant de remplacer un jeton, sinon le lien déjà reçu meurt. */
export async function envoiPublicRetenu(to, kind) {
  const [recent, duJour] = await Promise.all([
    envoyeDansLHeure(to, kind),
    prisma.emailLog.count({ where: { ...envoye, kind: { in: KINDS_PUBLICS }, sentAt: { gte: parisMidnight(parisIsoDay()) } } }),
  ]);

  if (recent) return true;

  const plafond = plafondDuJour();
  if (duJour < plafond) return false;

  const jour = parisIsoDay();
  if (jourSignale !== jour) {
    jourSignale = jour;
    console.warn(`[Email] plafond quotidien des envois publics atteint (${plafond}) : plus rien ne part avant minuit`);
  }

  return true;
}
