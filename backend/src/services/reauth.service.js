import bcrypt from 'bcryptjs';
import { prisma } from '../config/database.js';
import { logAudit } from './audit.service.js';
import { HttpForbiddenError, HttpTooManyRequestsError } from '../utils/httpErrors.js';

// Tous les refus d'une invite, quelle qu'elle soit, entament le même compte.
export const REFUS_D_INVITE = [
  'FAILED_ACCOUNT_REAUTH',
  'FAILED_PAYMENT_REAUTH',
  'FAILED_EXTRA_CONTRACT_PAYMENT_REAUTH',
  'FAILED_EXTRA_CONTRACT_ORDER_REAUTH',
  'FAILED_EXTRA_CONTRACT_REOPEN_REAUTH',
];
export const FENETRE_REFUS_MS = 15 * 60 * 1000;
export const REFUS_MAX = 10;

/* Compté par compte et en base, pas par IP en mémoire : une session volée ne
   repart pas de zéro en changeant d'adresse, ni au redémarrage du serveur. */
const refusRecents = (userId) => prisma.auditLog.count({
  where: { adminId: userId, action: { in: REFUS_D_INVITE }, createdAt: { gte: new Date(Date.now() - FENETRE_REFUS_MS) } }
});

/* Redemande le mot de passe de la session avant un geste sur un compte. Les refus
   sont journalisés : une invite que personne ne compte permet de deviner le mot
   de passe depuis une session laissée ouverte. */
export async function confirmPassword(req, password, { cible, details = {}, refus, action = 'FAILED_ACCOUNT_REAUTH' }) {
  // req.user ne porte pas l'empreinte : on la relit pour cette seule comparaison.
  const [compte, dejaRefuses] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true } }),
    refusRecents(req.user.id),
  ]);

  if (dejaRefuses >= REFUS_MAX) {
    throw new HttpTooManyRequestsError('Trop de tentatives, réessayez dans 15 minutes.');
  }

  const valide = typeof password === 'string'
    && password.length > 0
    && compte !== null
    && await bcrypt.compare(password, compte.password);

  if (valide) return;

  await logAudit(req, action, 'CRITICAL', cible, {
    ...details,
    motif: password ? 'mot de passe incorrect' : 'mot de passe absent'
  }, password ? 'MOT_DE_PASSE_INCORRECT' : 'MOT_DE_PASSE_ABSENT');

  // 403 et non 401 : le client lit tout 401 comme une session expirée et déconnecte.
  throw new HttpForbiddenError(`Mot de passe incorrect : ${refus}`);
}
