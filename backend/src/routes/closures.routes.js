import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';
import { getAllClosures, createClosure, updateClosure, deleteClosure } from '../controllers/closures.controller.js';

const router = Router();

router.get('/', authMiddleware, adminOnly, adminLimiter, getAllClosures);
router.post('/', authMiddleware, adminOnly, adminLimiter, createClosure);
router.put('/:id', authMiddleware, adminOnly, adminLimiter, updateClosure);
router.delete('/:id', authMiddleware, adminOnly, adminLimiter, deleteClosure);

export default router;
