import express from 'express';
import {
  getAllShifts,
  getShiftById,
  createShift,
  updateShift,
  deleteShift,
  proposeShift,
  leaveShift,
  updateVolunteerStatus,
  getPendingProposals,
  acceptProposal,
  refuseProposal,
  getMyShifts,
  duplicateShift
} from '../controllers/shifts.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Routes publiques (lecture seule pour adhérents)
router.get('/', authMiddleware, getAllShifts);
router.get('/my-shifts', authMiddleware, getMyShifts);
// Avant '/:id', qui prendrait « proposals » pour un identifiant.
router.get('/proposals', authMiddleware, adminOnly, adminLimiter, getPendingProposals);
router.get('/:id', authMiddleware, getShiftById);

// Se proposer / Se désister (adhérents)
router.post('/:id/propose', authMiddleware, proposeShift);
router.delete('/:id/leave', authMiddleware, leaveShift);

// Routes admin uniquement
router.post('/', authMiddleware, adminOnly, adminLimiter, createShift);
router.post('/:id/duplicate', authMiddleware, adminOnly, adminLimiter, duplicateShift);
router.put('/:id', authMiddleware, adminOnly, adminLimiter, updateShift);
router.delete('/:id', authMiddleware, adminOnly, adminLimiter, deleteShift);
router.put('/:shiftId/volunteers/:userId', authMiddleware, adminOnly, adminLimiter, updateVolunteerStatus);
router.post('/:shiftId/volunteers/:userId/accept', authMiddleware, adminOnly, adminLimiter, acceptProposal);
router.post('/:shiftId/volunteers/:userId/refuse', authMiddleware, adminOnly, adminLimiter, refuseProposal);

export default router;
