import express from 'express';
import {
  submitAccessRequest,
  getMyAccessRequest,
  getAllAccessRequests,
  approveAccessRequest,
  rejectAccessRequest,
  revokeAccessRequest,
  reassignAccessRequest,
  restoreAccessRequest,
  reopenAccessRequest,
} from '../controllers/producer-access-requests.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Demande d'accès à l'espace producteur, déposée par un compte connecté
router.post('/', authMiddleware, submitAccessRequest);
router.get('/me', authMiddleware, getMyAccessRequest);

// Routes admin
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllAccessRequests);
router.post('/:id/approve', authMiddleware, adminOnly, adminLimiter, approveAccessRequest);
router.post('/:id/reject', authMiddleware, adminOnly, adminLimiter, rejectAccessRequest);
router.post('/:id/revoke', authMiddleware, adminOnly, adminLimiter, revokeAccessRequest);
router.post('/:id/reassign', authMiddleware, adminOnly, adminLimiter, reassignAccessRequest);
router.post('/:id/restore', authMiddleware, adminOnly, adminLimiter, restoreAccessRequest);
router.post('/:id/reopen', authMiddleware, adminOnly, adminLimiter, reopenAccessRequest);

export default router;
