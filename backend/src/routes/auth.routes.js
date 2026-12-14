import express from 'express';
import {
  register,
  login,
  logout,
  getMe,
  updateMe,
  requestEmailChange,
  confirmEmailChange,
  acceptCgu,
  exportMe,
  deleteMe,
  confirmEmail,
  resendConfirmationEmail,
  forgotPassword,
  resetPassword,
  loginTotp,
  setupTotp,
  enableTotp,
  disableTotp
} from '../controllers/auth.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Route d'inscription
router.post('/register', register);

// Route de connexion
router.post('/login', login);
router.post('/login/totp', loginTotp);

// Double authentification, au choix de chaque admin ; le retrait reste ouvert à un compte rétrogradé.
router.post('/totp/setup', authMiddleware, adminOnly, adminLimiter, setupTotp);
router.post('/totp/enable', authMiddleware, adminOnly, adminLimiter, enableTotp);
router.post('/totp/disable', authMiddleware, disableTotp);

/* Confirmation de l'email — en POST, et non en GET.
   Le lien du message ouvre une page du site, pas cette route. Mais certaines
   passerelles de messagerie d'entreprise ouvrent les liens dans un navigateur
   sans tête pour les inspecter, JavaScript compris : une confirmation déclenchée
   au chargement de la page serait consommée par l'inspection, et l'adhérent
   trouverait un lien mort en arrivant. Aucune de ces passerelles ne fabrique de
   requête POST, qui reste donc réservée à un geste humain. */
router.post('/confirm/:token', confirmEmail);

router.post('/confirm-email-change/:token', confirmEmailChange);

// Renvoyer l'email de confirmation
router.post('/resend-confirmation', resendConfirmationEmail);

// Mot de passe oublié
router.post('/forgot-password', forgotPassword);

// Réinitialisation du mot de passe
router.post('/reset-password', resetPassword);

// Déconnexion — authMiddleware pose req.user, sans quoi la révocation du token est ignorée
router.post('/logout', authMiddleware, logout);

// Récupérer les informations de l'utilisateur connecté
router.get('/me', authMiddleware, getMe);

router.patch('/me', authMiddleware, updateMe);

// Redemande le mot de passe : limiteur de la connexion, monté dans app.js.
router.post('/me/email', authMiddleware, requestEmailChange);

// Acceptation des CGU en vigueur
router.post('/cgu', authMiddleware, acceptCgu);

// Export des données personnelles (RGPD art. 20)
router.get('/me/export', authMiddleware, exportMe);

// Suppression du compte (RGPD art. 17)
router.delete('/me', authMiddleware, deleteMe);

export default router;