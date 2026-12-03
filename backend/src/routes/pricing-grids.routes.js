import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';
import {
  listPricingGrids,
  previewPricingGrid,
  createPricingGrid,
  deletePricingGrid
} from '../controllers/pricing-grids.controller.js';

const router = Router();

router.get('/', authMiddleware, adminOnly, adminLimiter, listPricingGrids);
router.post('/preview', authMiddleware, adminOnly, adminLimiter, previewPricingGrid);
router.post('/', authMiddleware, adminOnly, adminLimiter, createPricingGrid);
router.delete('/:id', authMiddleware, adminOnly, adminLimiter, deletePricingGrid);

export default router;
