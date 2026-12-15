import { prisma } from '../config/database.js';
import { parisIsoDay, parisMidnight } from '../utils/parisDate.js';

// Messages qu'un inconnu, sans session, fait partir vers l'adresse de son choix.
export const KINDS_PUBLICS = ['EMAIL_VERIFICATION', 'ACCOUNT_ALREADY_EXISTS', 'PASSWORD_RESET', 'PRODUCER_INQUIRY_CONFIRMATION'];

const DELAI_MS = 60 * 60 * 1000;
const PLAFOND_PAR_DEFAUT = 100;
const PLAFOND_CONTACT_PAR_DEFAUT = 20;

const joursSignales = new Map();

const plafondDuJour = () => Number(process.env.PUBLIC_EMAIL_DAILY_CAP) || PLAFOND_PAR_DEFAUT;
const plafondContact = () => Number(process.env.CONTACT_EMAIL_DAILY_CAP) || PLAFOND_CONTACT_PAR_DEFAUT;
const envoye = { status: 'SENT' };

const envoyesDuJour = (kind) => prisma.emailLog.count({ where: { ...envoye, kind, sentAt: { gte: parisMidnight(parisIsoDay()) } } });

const signalerUneFoisParJour = (cle, texte) => {
  const jour = parisIsoDay();
  if (joursSignales.get(cle) === jour) return;
  joursSignales.set(cle, jour);
  console.warn(texte);
};

export const envoyeDansLHeure = async (to, kind) => (
  await prisma.emailLog.count({ where: { ...envoye, to, kind, sentAt: { gte: new Date(Date.now() - DELAI_MS) } } })
) > 0;

/* Vrai quand le message ne doit pas partir : même type déjà envoyé à cette
   adresse dans l'heure, ou plafond du jour (heure de Paris) atteint pour ces
   types. À appeler avant de remplacer un jeton, sinon le lien déjà reçu meurt. */
export async function envoiPublicRetenu(to, kind) {
  const [recent, duJour] = await Promise.all([
    envoyeDansLHeure(to, kind),
    envoyesDuJour({ in: KINDS_PUBLICS }),
  ]);

  if (recent) return true;

  const plafond = plafondDuJour();
  if (duJour < plafond) return false;

  signalerUneFoisParJour('publics', `[Email] plafond quotidien des envois publics atteint (${plafond}) : plus rien ne part avant minuit`);
  return true;
}

/* Vrai quand l'avis d'un message de contact ne doit pas partir : plafond du
   jour atteint. Pas de délai par adresse, l'avis va toujours à la même boîte. */
export async function avisDeContactRetenu() {
  const plafond = plafondContact();
  if (await envoyesDuJour('CONTACT_MESSAGE') < plafond) return false;

  signalerUneFoisParJour('contact', `[Email] plafond quotidien des avis de contact atteint (${plafond}) : les messages restent lisibles dans l'admin, sans avis avant minuit`);
  return true;
}
