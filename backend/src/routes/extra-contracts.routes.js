import express from 'express';
import {
  getMyExtraContracts,
  expressInterest,
  withdrawInterest,
  getAllExtraContractRequests,
  updateExtraContractRequestStatus,
  getOpenSeason,
  createExtraContractOrder,
  getMyExtraContractOrders,
  withdrawExtraContractOrder,
  downloadMyExtraContract,
} from '../controllers/extra-contracts.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Contrats œufs et épicerie, depuis l'espace adhérent
router.get('/me', authMiddleware, getMyExtraContracts);
router.post('/:slug/interest', authMiddleware, expressInterest);
router.delete('/:slug/interest', authMiddleware, withdrawInterest);
router.get('/me/orders', authMiddleware, getMyExtraContractOrders);
router.post('/me/orders/:id/withdraw', authMiddleware, withdrawExtraContractOrder);
router.get('/me/orders/:id/contract', authMiddleware, downloadMyExtraContract);
router.get('/:slug/season', authMiddleware, getOpenSeason);
router.post('/:slug/orders', authMiddleware, createExtraContractOrder);

// Routes admin
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllExtraContractRequests);
router.put('/:id/status', authMiddleware, adminOnly, adminLimiter, updateExtraContractRequestStatus);

export default router;
