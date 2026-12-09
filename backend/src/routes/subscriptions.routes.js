import express from 'express';
import {
  getAllSubscriptions,
  getSubscriptionById,
  createSubscription,
  recordChequesReceived,
  recordTransferSchedule,
  updatePayment,
  remitCheques,
  getTreasuryCheques,
  cancelSubscription,
  pauseSubscription,
  resumeSubscription,
  getMySubscription,
  getPricing,
  getSubscriptionRequests,
  getSubscriptionStats,
  generateContractFromSubscription,
  exportSubscriptions,
  exportSubscription
} from '../controllers/subscriptions.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter, limiteur } from '../middlewares/rateLimit.middleware.js';

/* La correction d'un chèque peut demander le mot de passe de l'administrateur.
   Une invite de mot de passe est un oracle : sans plafond, elle offrirait un
   moyen d'essayer des mots de passe depuis une session déjà ouverte. Même
   fenêtre que la connexion, un peu plus large — un trésorier qui se trompe deux
   fois de suite ne doit pas rester bloqué toute une permanence. */
const paymentLimiter = limiteur('paiement', {
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de tentatives, réessayez dans 15 minutes.' } },
});

const router = express.Router();

// Route publique — grille tarifaire affichée par le formulaire d'abonnement.
// Déclarée avant '/:id' : Express sert la première route qui correspond, et
// '/:id' capturerait « pricing » comme un identifiant.
router.get('/pricing', getPricing);

// Routes adhérents
router.get('/me', authMiddleware, getMySubscription);
// Contrat PDF : le contrôleur vérifie que l'appelant est admin ou propriétaire
router.get('/:id/contract', authMiddleware, generateContractFromSubscription);

// Routes admin
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllSubscriptions);
router.get('/stats', authMiddleware, adminOnly, adminLimiter, getSubscriptionStats);
router.get('/requests', authMiddleware, adminOnly, adminLimiter, getSubscriptionRequests);
// Comme '/pricing' plus haut : avant '/:id', qui prendrait « cheques » ou
// « export » pour un identifiant d'abonnement et répondrait 404.
router.get('/cheques', authMiddleware, adminOnly, adminLimiter, getTreasuryCheques);
router.get('/export', authMiddleware, adminOnly, adminLimiter, exportSubscriptions);
router.get('/:id', authMiddleware, adminOnly, adminLimiter, getSubscriptionById);
router.get('/:id/export', authMiddleware, adminOnly, adminLimiter, exportSubscription);
router.post('/', authMiddleware, adminOnly, adminLimiter, createSubscription);
router.post('/:id/cheques', authMiddleware, adminOnly, adminLimiter, recordChequesReceived);
router.post('/:id/transfers', authMiddleware, adminOnly, adminLimiter, recordTransferSchedule);
router.patch('/:id/cheques/:paymentId', paymentLimiter, authMiddleware, adminOnly, adminLimiter, updatePayment);
router.post('/:id/cheques/remit', paymentLimiter, authMiddleware, adminOnly, adminLimiter, remitCheques);
router.put('/:id/cancel', authMiddleware, adminOnly, adminLimiter, cancelSubscription);
router.put('/:id/pause', authMiddleware, adminOnly, adminLimiter, pauseSubscription);
router.put('/:id/resume', authMiddleware, adminOnly, adminLimiter, resumeSubscription);

export default router;