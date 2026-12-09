// Charge et contrôle les variables d'environnement EN PREMIER.
// Cet import doit rester en tête : il garantit que process.env est complet
// avant l'évaluation de tous les modules déclarés en dessous.
import './config/env.js';

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { connectDB, disconnectDB } from './config/database.js';
import { closeEmailTransport } from './services/email.service.js';
import { errorHandler } from './middlewares/error.middleware.js';
import { adminLimiter, limiteur } from './middlewares/rateLimit.middleware.js';
import { httpStatusCodes } from './utils/httpErrors.js';

// Import des routes
import authRoutes from './routes/auth.routes.js';
import producersRoutes from './routes/producers.routes.js';
import statsRoutes from './routes/stats.routes.js';
import adminRoutes from './routes/admin.routes.js';
import shiftsRoutes from './routes/shifts.routes.js';
import newslettersRoutes from './routes/newsletters.routes.js';
import producerInquiriesRoutes from './routes/producer-inquiries.routes.js';
import weeklyBasketsRoutes from './routes/weekly-baskets.routes.js';
import subscriptionsRoutes from './routes/subscriptions.routes.js';
import subscriptionRequestsRoutes from './routes/subscription-requests.routes.js';
import distributionRoutes from './routes/distribution.routes.js';
import recipesRoutes from './routes/recipes.routes.js';
import contactRoutes from './routes/contact.routes.js';
import closuresRoutes from './routes/closures.routes.js';
import pricingGridsRoutes from './routes/pricing-grids.routes.js';
import producerAbsencesRoutes from './routes/producer-absences.routes.js';
import producerAccessRequestsRoutes from './routes/producer-access-requests.routes.js';
import extraContractsRoutes from './routes/extra-contracts.routes.js';
import extraContractSeasonsRoutes from './routes/extra-contract-seasons.routes.js';
import producerSpaceRoutes from './routes/producer-space.routes.js';
import emailsRoutes from './routes/emails.routes.js';
import jobsRoutes from './routes/jobs.routes.js';
import { startScheduler } from './jobs/scheduler.js';
import { safeMessage } from './utils/safeMessage.js';
import { relaisDeConfiance } from './config/proxy.js';

const app = express();
const PORT = process.env.PORT || 4000;

// Cloudflare puis le proxy de Render : la règle de lecture vit dans config/proxy.js.
app.set('trust proxy', process.env.NODE_ENV === 'production' ? relaisDeConfiance : false);

// === MIDDLEWARES ===

// Sécurité avec helmet (protège contre certaines attaques)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameSrc: ["'none'"],
    },
  },
}));

// CORS - autorise le frontend à appeler l'API
// Déploiement : frontend sur Vercel (auxptitspois.fr), backend sur Render
// → Ajouter l'URL Vercel de prévisualisation si besoin (ex: https://amap-website-xxx.vercel.app)
// → FRONTEND_URL doit être défini dans les variables d'env Render (ex: https://auxptitspois.fr)
const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  process.env.FRONTEND_URL,   // à configurer sur Render : https://auxptitspois.fr
  'https://auxptitspois.fr',
  'https://www.auxptitspois.fr',
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // Requête sans Origin : appel serveur à serveur (composants serveur Next,
    // health check Render, Postman). Ce n'est pas un navigateur, CORS ne
    // s'applique pas — on laisse passer sans en-tête d'autorisation.
    if (!origin) {
      return callback(null, false);
    }
    // Refuser, ce n'est pas planter : callback(null, false) n'ajoute aucun
    // en-tête CORS, le navigateur bloque donc la lecture de la réponse. Lever
    // une Error ferait répondre 500 à tout le monde, y compris aux clients
    // non-navigateur. La protection CSRF, elle, tient au cookie SameSite=Lax.
    callback(null, ALLOWED_ORIGINS.includes(origin));
  },
  credentials: true,
};
app.use(cors(corsOptions));

// Parse le JSON dans le body des requêtes (limité à 100kb)
// Seul format accepté : aucune route ne consomme de formulaire URL-encoded, et
// c'est le seul corps qu'un formulaire HTML hostile peut envoyer sans préflight.
app.use(express.json({ limit: '100kb' }));

// Parse les cookies
app.use(cookieParser());

// Rate limiting — global (anti-DoS basique sur toute l'API)
const globalLimiter = limiteur('global', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de requêtes, réessayez dans 15 minutes.' } },
  /* Le webhook Brevo a son propre plafond, plus haut. Une newsletter à deux
     cents adhérents fait revenir deux cents événements depuis une poignée
     d'adresses IP : sous le plafond commun, le compte-rendu de l'envoi se
     ferait couper au milieu, et les rebonds perdus sont précisément ceux qu'on
     voulait voir. */
  skip: (req) => req.path === '/emails/brevo',
});
app.use('/api', globalLimiter);

// Rate limiting — authentification (anti brute-force)
const authLimiter = limiteur('authentification', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de tentatives, réessayez dans 15 minutes.' } },
});

// Rate limiting — génération PDF Puppeteer (coûteux)
const pdfLimiter = limiteur('contrat PDF', {
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de requêtes, réessayez dans une minute.' } },
});

// Rate limiting — endpoints publics sensibles (inscription, contact, formulaires)
const publicLimiter = limiteur('formulaire public', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de tentatives, réessayez dans 15 minutes.' } },
});

/* Rate limiting — envoi d'une newsletter

   Cette route est déjà réservée aux administrateurs, ce qui suffisait à la
   laisser sous le seul plafond global de 300 requêtes par quart d'heure. Sauf
   que ce plafond autorise trois cents envois de masse en quinze minutes, chacun
   pouvant toucher l'ensemble des adhérents : un compte administrateur compromis
   ne vide pas seulement le quota Brevo, il brûle la réputation d'expéditeur du
   domaine — et l'association ne peut alors plus prévenir personne de la
   distribution du mercredi.

   Cinq par heure, donc, ce qui reste très au-dessus de l'usage réel : une AMAP
   écrit à ses adhérents une fois par semaine, pas cinq fois par heure. La
   programmation partage le même plafond : poser une date, c'est déclencher un
   envoi, seulement plus tard. */
const newsletterSendLimiter = limiteur('envoi de newsletter', {
  windowMs: 60 * 60 * 1000, // 1 heure
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop d\'envois de newsletter, réessayez dans une heure.' } },
});

/* Rate limiting — désabonnement

   Route publique par nécessité : le lien d'un email doit s'ouvrir sans session.
   Le sceau de l'URL empêche de désabonner autrui, mais rien n'empêche de
   marteler l'adresse avec des sceaux au hasard, chaque essai coûtant un calcul
   d'empreinte et une requête en base.

   Le plafond est volontairement large : un désabonnement en un clic est posté
   par les serveurs de Gmail, pas par la machine de l'adhérent, et plusieurs
   dizaines d'adhérents peuvent donc arriver derrière la même poignée d'adresses
   IP. Un plafond serré transformerait une vague de désabonnements légitimes en
   erreurs — c'est-à-dire en plaintes pour spam. */
const unsubscribeLimiter = limiteur('désabonnement', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de requêtes, réessayez dans 15 minutes.' } },
});

/* Rate limiting — webhook Brevo

   Large, parce que le débit normal l'est : chaque message envoyé produit au
   moins un événement, et un envoi de masse les fait tous revenir en quelques
   minutes. Le plafond ne protège pas d'un abus — le secret s'en charge — mais
   d'un emballement qui remplirait la base. */
const webhookLimiter = limiteur('webhook Brevo', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de requêtes.' } },
});

/* Rate limiting — recettes

   Routes publiques dont chaque requête part en appels sortants vers Google
   Translate et TheMealDB : le plafond protège surtout l'adresse IP du backend
   d'un blocage par ces services. Le serveur Next lit aussi la fiche, pour ses
   seules métadonnées : un refus ne lui coûte que le titre de l'onglet. */
const recipeLimiter = limiteur('recettes', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de recherches, réessayez dans 15 minutes.' } },
});

/* Rate limiting — demande d'accès producteur

   Un compte en dépose une, rarement deux. Monté sur le seul POST : les routes
   admin de ce chemin passent par adminLimiter. */
const producerAccessLimiter = limiteur('demande d\'accès producteur', {
  windowMs: 60 * 60 * 1000, // 1 heure
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Trop de demandes, réessayez dans une heure.' } },
});

// === ROUTES ===

// Route de base
app.get('/api', (_req, res) => {
  res.json({
    message: 'Bienvenue sur l\'API Aux P\'tits Pois 🌱',
    version: '1.0.0'
  });
});

// Route de santé
app.get('/api/health', (_req, res) => {
  res.json({ status: 'OK' });
});

// Routes de l'application
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/me/email', authLimiter);
app.use('/api/auth/register', publicLimiter);
app.use('/api/auth/resend-confirmation', publicLimiter);
app.use('/api/auth/confirm-email-change', publicLimiter);
app.use('/api/auth/reset-password', publicLimiter);
app.use('/api/auth/confirm', publicLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/producers', producersRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/admin', adminLimiter);
app.use('/api/admin', adminRoutes);

// Routes supplémentaires
app.use('/api/shifts', shiftsRoutes);
// Avant le routeur, comme pdfLimiter : monté après, il ne verrait jamais passer
// la requête.
app.use('/api/newsletters/:id/send', newsletterSendLimiter);
// Sur le POST seul : annuler une programmation ne déclenche aucun envoi.
app.post('/api/newsletters/:id/schedule', newsletterSendLimiter);
app.use('/api/newsletters/unsubscribe', unsubscribeLimiter);
app.use('/api/newsletters/resubscribe', unsubscribeLimiter);
app.use('/api/newsletters', newslettersRoutes);
// Sur le POST seul : les routes admin de ce chemin passent par adminLimiter.
app.post('/api/producer-inquiries', publicLimiter);
app.use('/api/producer-inquiries', producerInquiriesRoutes);
app.use('/api/weekly-baskets', weeklyBasketsRoutes);
app.use('/api/subscriptions/:id/contract', pdfLimiter);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/subscription-requests/:id/contract', pdfLimiter);
app.use('/api/subscription-requests', subscriptionRequestsRoutes);
app.use('/api/distribution', distributionRoutes);
app.use('/api/recipes', recipeLimiter);
app.use('/api/recipes', recipesRoutes);
app.use('/api/contact', publicLimiter);
app.use('/api/contact', contactRoutes);
app.use('/api/closures', closuresRoutes);
app.use('/api/pricing-grids', pricingGridsRoutes);
app.use('/api/producer-absences', producerAbsencesRoutes);
app.post('/api/producer-access-requests', producerAccessLimiter);
app.use('/api/producer-access-requests', producerAccessRequestsRoutes);
// Écritures seules (POST et DELETE) ; compteur partagé avec les formulaires publics.
app.use('/api/extra-contracts/:kind/interest', publicLimiter);
app.use('/api/extra-contracts/me/orders/:id/contract', pdfLimiter);
app.use('/api/extra-contracts', extraContractsRoutes);
app.use('/api/extra-contract-seasons/:id/orders/:orderId/contract', pdfLimiter);
app.use('/api/extra-contract-seasons', extraContractSeasonsRoutes);
app.use('/api/producer', producerSpaceRoutes);
app.use('/api/emails/brevo', webhookLimiter);
app.use('/api/emails', emailsRoutes);
app.use('/api/jobs', jobsRoutes);

// Route 404 - si aucune route ne correspond
app.use((_req, res) => {
  res.status(httpStatusCodes.NOT_FOUND).json({
    success: false,
    error: { message: 'Route non trouvée' }
  });
});

// Middleware de gestion des erreurs (doit être en dernier)
app.use(errorHandler);

// === DÉMARRAGE DU SERVEUR ===

const startServer = async () => {
  try {
    await connectDB();
    startScheduler();

    app.listen(PORT, () => {
      console.log(`✅ Serveur backend démarré sur http://localhost:${PORT}`);
      console.log(`📚 Documentation API: http://localhost:${PORT}/api`);
      console.log(`💚 Health check: http://localhost:${PORT}/api/health`);
    });
  } catch (error) {
    console.error(`❌ Erreur au démarrage du serveur : ${safeMessage(error)}`);
    process.exit(1);
  }
};

// GESTION DE L'ARRÊT PROPRE DU SERVEUR

process.on('SIGINT', async () => {
  console.log('\n⏳ Arrêt du serveur en cours...');
  closeEmailTransport();
  await disconnectDB();
  console.log('👋 Serveur arrêté proprement');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n⏳ Arrêt du serveur en cours...');
  closeEmailTransport();
  await disconnectDB();
  console.log('👋 Serveur arrêté proprement');
  process.exit(0);
});

startServer();
