import express from 'express';
import {
  createProducer,
  updateProducer,
  deleteProducer,
  getAllProducers,
  createProduct,
  updateProduct,
  deleteProduct,
  getAllProducts,
  getStats,
  getAllUsers,
  getUserDirectory,
  changeUserRole,
  resetUserTotp,
  deleteUser,
  getExampleStats,
  deleteAllExamples,
  globalSearch,
  getAuditLogs
} from '../controllers/admin.controller.js';
import {
  getAllContactMessages,
  updateContactMessageStatus,
  deleteContactMessage
} from '../controllers/contact.controller.js';
import {
  getAllRecipes,
  getRecipeOptions,
  getRecipe,
  createRecipe,
  updateRecipe,
  publishRecipe,
  unpublishRecipe
} from '../controllers/recipes-admin.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { adminOnly } from '../middlewares/role.middleware.js';

const router = express.Router();

// Toutes les routes nécessitent d'être admin
router.use(authMiddleware, adminOnly);

// GESTION DES PRODUCTEURS
router.get('/producers', getAllProducers);
router.post('/producers', createProducer);
router.put('/producers/:id', updateProducer);
router.delete('/producers/:id', deleteProducer);

// GESTION DES PRODUITS
router.get('/products', getAllProducts);
router.post('/products', createProduct);
router.put('/products/:id', updateProduct);
router.delete('/products/:id', deleteProduct);

// GESTION DES RECETTES
router.get('/recipes', getAllRecipes);
router.get('/recipes/options', getRecipeOptions);
router.get('/recipes/:id', getRecipe);
router.post('/recipes', createRecipe);
router.put('/recipes/:id', updateRecipe);
router.post('/recipes/:id/publish', publishRecipe);
router.post('/recipes/:id/unpublish', unpublishRecipe);

// GESTION DES UTILISATEURS
router.get('/users', getAllUsers);
router.get('/users/directory', getUserDirectory);
router.put('/users/:userId/role', changeUserRole);
router.delete('/users/:userId/totp', resetUserTotp);
router.delete('/users/:userId', deleteUser);

// GESTION DES THÈMES SAISONNIERS

// STATISTIQUES
router.get('/stats', getStats);

// RECHERCHE GLOBALE
router.get('/search', globalSearch);

// GESTION DES EXEMPLES DE DONNÉES
router.get('/examples/stats', getExampleStats);
router.delete('/examples', deleteAllExamples);

// JOURNAL D'AUDIT
router.get('/audit-logs', getAuditLogs);

// MESSAGES DE CONTACT
router.get('/contact', getAllContactMessages);
router.put('/contact/:id/status', updateContactMessageStatus);
router.delete('/contact/:id', deleteContactMessage);

export default router;