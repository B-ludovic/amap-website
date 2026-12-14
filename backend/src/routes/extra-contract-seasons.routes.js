import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter, paymentPasswordLimiter } from '../middlewares/rateLimit.middleware.js';
import {
  listSeasons,
  getSeason,
  createSeason,
  updateSeason,
  updateSeasonStatus,
  addSeasonDate,
  updateSeasonDate,
  deleteSeasonDate,
  addSeasonProduct,
  updateSeasonProduct,
  deleteSeasonProduct,
  reorderSeasonProducts
} from '../controllers/extra-contract-seasons.controller.js';
import {
  listSeasonOrders,
  acceptSeasonOrder,
  rejectSeasonOrder,
  cancelSeasonOrder,
  reopenSeasonOrder,
  updateSeasonOrderPayment,
  listExtraContractPayments,
  remitSeasonCheques,
  downloadSeasonOrderContract,
  getSeasonSummary,
  exportSeasonSummary
} from '../controllers/extra-contract-orders.controller.js';

const router = Router();
const admin = [authMiddleware, adminOnly, adminLimiter];

router.get('/', ...admin, listSeasons);
router.post('/', ...admin, createSeason);
// Avant /:id, qui prendrait « payments » pour un identifiant de saison.
router.get('/payments', ...admin, listExtraContractPayments);
router.get('/:id', ...admin, getSeason);
router.put('/:id', ...admin, updateSeason);
router.put('/:id/status', ...admin, updateSeasonStatus);

router.post('/:id/dates', ...admin, addSeasonDate);
router.put('/:id/dates/:dateId', ...admin, updateSeasonDate);
router.delete('/:id/dates/:dateId', ...admin, deleteSeasonDate);

router.post('/:id/products', ...admin, addSeasonProduct);
// Avant /:productId, qui prendrait « order » pour un identifiant.
router.put('/:id/products/order', ...admin, reorderSeasonProducts);
router.put('/:id/products/:productId', ...admin, updateSeasonProduct);
router.delete('/:id/products/:productId', ...admin, deleteSeasonProduct);

router.get('/:id/orders', ...admin, listSeasonOrders);
router.post('/:id/orders/:orderId/accept', ...admin, acceptSeasonOrder);
router.post('/:id/orders/:orderId/reject', ...admin, rejectSeasonOrder);
router.patch('/:id/orders/:orderId/payments/:paymentId', paymentPasswordLimiter, ...admin, updateSeasonOrderPayment);
router.post('/:id/orders/:orderId/cancel', paymentPasswordLimiter, ...admin, cancelSeasonOrder);
router.post('/:id/orders/:orderId/reopen', paymentPasswordLimiter, ...admin, reopenSeasonOrder);
router.get('/:id/orders/:orderId/contract', ...admin, downloadSeasonOrderContract);
router.post('/:id/payments/remit', ...admin, remitSeasonCheques);

router.get('/:id/summary', ...admin, getSeasonSummary);
router.get('/:id/summary/export', ...admin, exportSeasonSummary);

export default router;
