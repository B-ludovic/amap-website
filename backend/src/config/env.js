/* Chargement et contrôle de la configuration, avant tout le reste.

   Ce module est importé en premier par server.js. En ESM, les imports sont
   évalués avant le corps du fichier qui les déclare : un dotenv.config() écrit
   dans le corps de server.js s'exécute donc APRÈS que tous les modules importés
   ont été évalués, y compris ceux qui lisent process.env à la construction.
   Placer le chargement ici, dans un module importé en tête, remet les choses
   dans l'ordre : la configuration est en place avant que quoi que ce soit la lise.

   Le contrôle qui suit refuse le démarrage plutôt que d'accepter une
   configuration incomplète. Sans lui, un serveur privé de JWT_SECRET démarre,
   répond 200 sur /api/health, et ne rate que les connexions — la supervision
   voit un service en bonne santé pendant que personne ne peut se connecter. */

import 'dotenv/config';

const REQUIRED_ENV = ['DATABASE_URL', 'JWT_SECRET', 'FRONTEND_URL'];

const missing = REQUIRED_ENV.filter((key) => !process.env[key]);

if (missing.length > 0) {
  console.error(`❌ Variables d'environnement manquantes : ${missing.join(', ')}`);
  console.error('   Le serveur ne peut pas démarrer sans elles.');
  process.exit(1);
}

/* Identifiants du relais SMTP, contrôlés à part parce qu'ils ne bloquent pas le
   même périmètre. Sans eux, email.service.js construit son transporteur avec des
   identifiants undefined : chaque envoi échoue, l'échec est avalé par un catch
   qui renvoie { success: false } sans que personne le lise, et inscription,
   réinitialisation de mot de passe et newsletters se taisent. C'est le piège
   décrit plus haut, appliqué aux emails.

   Exigés seulement en production : y travailler localement sur la pagination
   admin ne devrait pas réclamer une clé Brevo valide. En développement, un
   avertissement bruyant suffit — l'important est de savoir pourquoi rien
   n'arrive, pas d'être empêché de coder. */
const REQUIRED_MAIL_ENV = ['BREVO_SMTP_USER', 'BREVO_SMTP_KEY'];

const missingMail = REQUIRED_MAIL_ENV.filter((key) => !process.env[key]);

if (missingMail.length > 0) {
  if (process.env.NODE_ENV === 'production') {
    console.error(`❌ Identifiants SMTP manquants : ${missingMail.join(', ')}`);
    console.error('   Le serveur refuse de démarrer : aucun email ne partirait.');
    process.exit(1);
  }
  console.warn(`⚠️  Identifiants SMTP manquants : ${missingMail.join(', ')}`);
  console.warn('   Aucun email ne sera envoyé. Voir .env.example pour les récupérer.');
}

/* Clé des seconds facteurs. Sans elle, un admin qui a activé la double
   authentification ne peut plus se connecter : la production refuse de démarrer
   plutôt que de l'enfermer dehors. */
if (!/^[0-9a-f]{64}$/i.test(process.env.TOTP_ENCRYPTION_KEY ?? '')) {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ TOTP_ENCRYPTION_KEY manquante ou invalide (64 caractères hexadécimaux attendus).');
    console.error('   Le serveur refuse de démarrer : les admins en double authentification resteraient dehors.');
    process.exit(1);
  }
  console.warn('⚠️  TOTP_ENCRYPTION_KEY manquante ou invalide : la double authentification est indisponible.');
}

/* Secret que la règle de la zone Cloudflare pose sur chaque requête vers l'API.
   Sans lui, la production refuserait tout : elle refuse plutôt de démarrer. */
if ((process.env.CLOUDFLARE_ZONE_SECRET ?? '').length < 32) {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ CLOUDFLARE_ZONE_SECRET manquant ou trop court (32 caractères au moins).');
    console.error('   Le serveur refuse de démarrer : aucune requête passée par Cloudflare ne serait reconnue.');
    process.exit(1);
  }
}

/* Secret du webhook Brevo. Son absence ne casse rien de visible — le site
   envoie ses emails exactement comme avant — mais la route refuse alors tous
   les appels, et plus aucun rebond ne remonte : les adresses mortes
   redeviennent silencieuses. C'est une panne qui ne se voit pas, d'où
   l'avertissement au démarrage plutôt qu'un simple oubli dans .env.example. */
if (!process.env.BREVO_WEBHOOK_SECRET) {
  console.warn('⚠️  BREVO_WEBHOOK_SECRET manquant : le webhook Brevo refusera tous les appels,');
  console.warn('   aucun rebond ni plainte pour spam ne sera enregistré.');
}

/* Secret de l'horloge externe des jobs. Même logique que le webhook : sans lui
   la route refuse tout, et sur Render gratuit les jobs ne tournent plus que
   lorsqu'un visiteur réveille le serveur. */
if (!process.env.JOBS_SECRET) {
  console.warn('⚠️  JOBS_SECRET manquant : la route des jobs refusera tous les appels,');
  console.warn('   les jobs ne tourneront que lorsque le serveur est éveillé par du trafic.');
}
