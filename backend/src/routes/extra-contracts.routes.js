import express from 'express';
import {
  getMyExtraContracts,
  expressInterest,
  withdrawInterest,
  getAllExtraContractRequests,
  updateExtraContractRequestStatus,
  getOpenSeason,
  previewExtraContractOrder,
  createExtraContractOrder,
  getMyExtraContractOrders,
  withdrawExtraContractOrder,
  downloadMyExtraContract,
} from '../controllers/extra-contracts.controller.js';
import { createContract, getContract, updateContract, deleteContract } from '../controllers/extra-contract-admin.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Contrats, depuis l'espace adhérent
router.get('/me', authMiddleware, getMyExtraContracts);
router.post('/:slug/interest', authMiddleware, expressInterest);
router.delete('/:slug/interest', authMiddleware, withdrawInterest);
router.get('/me/orders', authMiddleware, getMyExtraContractOrders);
router.post('/me/orders/:id/withdraw', authMiddleware, withdrawExtraContractOrder);
router.get('/me/orders/:id/contract', authMiddleware, downloadMyExtraContract);
router.get('/:slug/season', authMiddleware, getOpenSeason);
router.post('/:slug/orders/preview', authMiddleware, previewExtraContractOrder);
router.post('/:slug/orders', authMiddleware, createExtraContractOrder);

// Routes admin : intérêts
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllExtraContractRequests);
router.put('/:id/status', authMiddleware, adminOnly, adminLimiter, updateExtraContractRequestStatus);

// Routes admin : contrats, par leur adresse ; après /me, qui reste à l'adhérent
router.post('/', authMiddleware, adminOnly, adminLimiter, createContract);
router.get('/:slug', authMiddleware, adminOnly, adminLimiter, getContract);
router.put('/:slug', authMiddleware, adminOnly, adminLimiter, updateContract);
router.delete('/:slug', authMiddleware, adminOnly, adminLimiter, deleteContract);

export default router;
