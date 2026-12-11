import express from 'express';
import {
  getDistributionBasket,
  getDistributionList,
  markAsPickedUp,
  getDistributionStats,
  exportDistributionList
} from '../controllers/distribution.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Toutes les routes nécessitent une authentification admin
router.use(authMiddleware);

router.get('/basket', adminOnly, adminLimiter, getDistributionBasket);
router.get('/list/:weeklyBasketId', adminOnly, adminLimiter, getDistributionList);
router.put('/pickup/:pickupId', adminOnly, adminLimiter, markAsPickedUp);
router.get('/stats/:weeklyBasketId', adminOnly, adminLimiter, getDistributionStats);
router.get('/export/:weeklyBasketId', adminOnly, adminLimiter, exportDistributionList);

export default router;