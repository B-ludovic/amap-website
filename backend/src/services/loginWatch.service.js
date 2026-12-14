import { prisma } from '../config/database.js';
import { logAudit } from './audit.service.js';
import emailService from './email.service.js';
import { envoyeDansLHeure } from './publicEmailGuard.service.js';
import { safeMessage } from '../utils/safeMessage.js';

const SEUIL_ECHECS = 5;
const HEURE_MS = 60 * 60 * 1000;
const SEUIL_CODES_REFUSES = 5;
const QUART_D_HEURE_MS = 15 * 60 * 1000;

// Personne n'est connecté : l'auteur d'un échec est anonyme, pas « système ».
const anonyme = (req) => ({ ip: req.ip, socket: req.socket, user: { email: 'anonyme' } });

/* Hors de la requête : attendre l'envoi ralentirait la réponse sur les seuls
   comptes ADMIN, et dirait lesquels le sont. */
const enArrierePlan = (travail, quoi) => {
  // Par then : une erreur levée avant la première attente serait sinon remontée dans la requête.
  void Promise.resolve().then(travail).catch((error) => console.error(`[Connexion] ${quoi} : ${safeMessage(error)}`));
};

async function alerterSiInsistance(user) {
  const echecs = await prisma.auditLog.count({
    where: { action: 'FAILED_LOGIN', targetId: user.id, createdAt: { gte: new Date(Date.now() - HEURE_MS) } },
  });

  if (echecs < SEUIL_ECHECS || await envoyeDansLHeure(user.email, 'ADMIN_LOGIN_FAILURES_NOTICE')) return;

  await emailService.sendAdminLoginFailuresNotice(user, { echecs });
}

// user : le compte visé, ou null si l'adresse ne correspond à aucun compte actif.
export async function consignerEchecDeConnexion(req, user) {
  if (!user) {
    await logAudit(anonyme(req), 'FAILED_LOGIN', 'IMPORTANT', {}, null, 'COMPTE_INCONNU');
    return;
  }

  await logAudit(anonyme(req), 'FAILED_LOGIN', 'IMPORTANT', { type: 'User', id: user.id, label: user.email }, null, 'MOT_DE_PASSE');

  if (user.role === 'ADMIN') enArrierePlan(() => alerterSiInsistance(user), 'alerte d\'échecs non envoyée');
}

export async function consignerConnexionAdmin(req, user) {
  await logAudit({ ip: req.ip, socket: req.socket, user }, 'ADMIN_LOGIN', 'IMPORTANT', { type: 'User', id: user.id, label: user.email });
}

// Au mot de passe accepté : avec un second facteur, le courriel part avant le code.
export function prevenirConnexionAdmin(req, user, { codeDemande = false } = {}) {
  enArrierePlan(() => emailService.sendAdminLoginNotice(user, { ip: req.ip, codeDemande }), 'avis de connexion non envoyé');
}

/* Seul qui a le mot de passe atteint l'étape du code : ce plafond par compte ne
   donne à personne d'autre le moyen de bloquer un admin. */
export const tropDeCodesRefuses = async (userId) => await prisma.auditLog.count({
  where: { action: 'FAILED_TOTP', targetId: userId, createdAt: { gte: new Date(Date.now() - QUART_D_HEURE_MS) } },
}) >= SEUIL_CODES_REFUSES;

// req.user absent à la connexion : l'auteur est alors anonyme.
export async function consignerCodeRefuse(req, user, motif) {
  const auteur = req.user ? req : anonyme(req);
  await logAudit(auteur, 'FAILED_TOTP', 'CRITICAL', { type: 'User', id: user.id, label: user.email }, null, motif);
}
