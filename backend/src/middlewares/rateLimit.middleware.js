import rateLimit from 'express-rate-limit';
import { maskTokens } from '../utils/safeMessage.js';

/* Une ligne au premier refus de chaque fenêtre, pas à chaque refus : une attaque
   qui insiste noierait sinon les logs. Le chemin perd sa query string, qui peut
   porter un secret (?s= du webhook Brevo). */
export function signalerLimite(nom) {
  return (req, res, _next, options) => {
    const { used, limit } = req.rateLimit;

    if (used === limit + 1) {
      const chemin = maskTokens(req.originalUrl.split('?')[0]);
      console.warn(`[RateLimit] ${nom} : ${req.ip} bloqué sur ${req.method} ${chemin} après ${limit} requêtes`);
    }

    res.status(options.statusCode).send(options.message);
  };
}

// Seule porte vers express-rate-limit : un limiteur créé ailleurs refuserait en silence.
export function limiteur(nom, options) {
  return rateLimit({ ...options, handler: signalerLimite(nom) });
}

/* Une seule instance, donc un seul compteur pour toute l'activité admin : monté
   sur /api/admin dans server.js, et juste après adminOnly dans les autres
   routeurs, pour qu'un membre ne l'entame jamais. */
export const adminLimiter = limiteur('admin', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de requêtes admin, réessayez dans 15 minutes.' } },
});

/* La correction d'un règlement peut demander le mot de passe de l'administrateur.
   Une invite de mot de passe est un oracle : sans plafond, elle offrirait un
   moyen d'essayer des mots de passe depuis une session déjà ouverte. Même
   fenêtre que la connexion, un peu plus large — un trésorier qui se trompe deux
   fois de suite ne doit pas rester bloqué toute une permanence. Une seule
   instance pour les légumes et l'épicerie : un seul compteur d'essais. */
export const paymentLimiter = limiteur('paiement', {
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de tentatives, réessayez dans 15 minutes.' } },
});

// Épicerie : seule une requête qui porte un mot de passe entame le compteur commun.
export const paymentPasswordLimiter = (req, res, next) => (
  req.body?.password === undefined ? next() : paymentLimiter(req, res, next)
);
