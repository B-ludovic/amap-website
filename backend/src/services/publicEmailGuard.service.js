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

/* Vrai quand l'avis d'un formulaire public ne doit pas partir vers la boîte de
   l'AMAP : plafond du jour atteint, compté par formulaire pour que l'un ne fasse
   pas taire l'autre. Pas de délai par adresse, la boîte est toujours la même. */
async function avisPublicRetenu(kind, formulaire, contenus) {
  const plafond = plafondContact();
  if (await envoyesDuJour(kind) < plafond) return false;

  signalerUneFoisParJour(formulaire, `[Email] plafond quotidien des avis de ${formulaire} atteint (${plafond}) : les ${contenus} restent lisibles dans l'admin, sans avis avant minuit`);
  return true;
}

export const avisDeContactRetenu = () => avisPublicRetenu('CONTACT_MESSAGE', 'contact', 'messages');
export const avisDeCandidatureRetenu = () => avisPublicRetenu('PRODUCER_INQUIRY_NOTICE', 'candidature', 'candidatures');

// Un avis de ce type est-il déjà parti dans l'heure pour cette même ligne ?
export const avisDejaParti = async (kind, ref) => (
  await prisma.emailLog.count({ where: { ...envoye, kind, ref, sentAt: { gte: new Date(Date.now() - DELAI_MS) } } })
) > 0;
