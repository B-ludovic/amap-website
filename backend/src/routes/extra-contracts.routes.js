import express from 'express';
import {
  getMyExtraContracts,
  expressInterest,
  withdrawInterest,
  getAllExtraContractRequests,
  updateExtraContractRequestStatus,
} from '../controllers/extra-contracts.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Contrats œufs et épicerie, depuis l'espace adhérent
router.get('/me', authMiddleware, getMyExtraContracts);
router.post('/:kind/interest', authMiddleware, expressInterest);
router.delete('/:kind/interest', authMiddleware, withdrawInterest);

// Routes admin
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllExtraContractRequests);
router.put('/:id/status', authMiddleware, adminOnly, adminLimiter, updateExtraContractRequestStatus);

export default router;
