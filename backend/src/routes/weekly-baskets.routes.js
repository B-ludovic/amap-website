import express from 'express';
import {
  getAllWeeklyBaskets,
  getWeeklyBasketById,
  getWeeklyBasketStall,
  getCurrentWeeklyBasket,
  getPreviousWeeklyBaskets,
  createWeeklyBasket,
  updateWeeklyBasket,
  deleteWeeklyBasket,
  publishWeeklyBasket,
  duplicateWeeklyBasket,
  addProductToBasket,
  updateBasketProduct,
  removeProductFromBasket
} from '../controllers/weekly-baskets.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';
import { adminLimiter } from '../middlewares/rateLimit.middleware.js';

const router = express.Router();

// Routes publiques
router.get('/current', getCurrentWeeklyBasket); // Panier de la semaine en cours
router.get('/previous', getPreviousWeeklyBaskets); // Derniers paniers distribués, pour l'exemple

// Routes admin uniquement
router.get('/', authMiddleware, adminOnly, adminLimiter, getAllWeeklyBaskets);
router.get('/:id', authMiddleware, adminOnly, adminLimiter, getWeeklyBasketById);
router.post('/', authMiddleware, adminOnly, adminLimiter, createWeeklyBasket);
router.put('/:id', authMiddleware, adminOnly, adminLimiter, updateWeeklyBasket);
router.delete('/:id', authMiddleware, adminOnly, adminLimiter, deleteWeeklyBasket);
router.post('/:id/publish', authMiddleware, adminOnly, adminLimiter, publishWeeklyBasket);
router.post('/:id/duplicate', authMiddleware, adminOnly, adminLimiter, duplicateWeeklyBasket);
router.get('/:id/stall', authMiddleware, adminOnly, adminLimiter, getWeeklyBasketStall);

// Gestion des produits dans le panier
router.post('/:id/products', authMiddleware, adminOnly, adminLimiter, addProductToBasket);
router.put('/:id/products/:itemId', authMiddleware, adminOnly, adminLimiter, updateBasketProduct);
router.delete('/:id/products/:itemId', authMiddleware, adminOnly, adminLimiter, removeProductFromBasket);

export default router;