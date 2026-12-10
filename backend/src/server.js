// Charge et contrôle les variables d'environnement EN PREMIER.
// Cet import doit rester en tête : il garantit que process.env est complet
// avant l'évaluation de tous les modules déclarés en dessous.
import './config/env.js';

// L'application s'assemble dans app.js : les tests de bout en bout la chargent sans base ni planificateur.
import app from './app.js';
import { connectDB, disconnectDB } from './config/database.js';
import { closeEmailTransport } from './services/email.service.js';
import { startScheduler } from './jobs/scheduler.js';
import { safeMessage } from './utils/safeMessage.js';

const PORT = process.env.PORT || 4000;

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
