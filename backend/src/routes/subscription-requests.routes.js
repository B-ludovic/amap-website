import express from 'express';
import {
  submitRequest,
  getCalendar,
  getAllRequests,
  getRequestById,
  updateRequestStatus,
  approveAndCreateSubscription,
  generateContract
} from '../controllers/subscription-requests.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Route protégée - formulaire de demande d'abonnement (nécessite d'être connecté)
router.post('/', authMiddleware, submitRequest);

// Route publique - formules ouvertes, période et prix. Avant '/:id', qui
// prendrait « calendar » pour un identifiant.
router.get('/calendar', getCalendar);

// Routes admin
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllRequests);
router.get('/:id', authMiddleware, adminOnly, adminLimiter, getRequestById);
router.put('/:id/status', authMiddleware, adminOnly, adminLimiter, updateRequestStatus);
router.post('/:id/approve', authMiddleware, adminOnly, adminLimiter, approveAndCreateSubscription);
router.get('/:id/contract', authMiddleware, adminOnly, adminLimiter, generateContract);

export default router;
