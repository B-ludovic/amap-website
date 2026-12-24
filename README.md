# 🫛 Aux P'tits Pois - Site AMAP

Plateforme web moderne pour la gestion d'une AMAP (Association pour le Maintien d'une Agriculture Paysanne).

## 📸 Aperçu

### Interface publique (Desktop)
![Page d'accueil](screenshots/accueil.png)
![Nos producteurs](screenshots/nos-producteurs.png)
![Nos abonnements](screenshots/nos-abonnements.png)
![Inscription](screenshots/inscription.png)
![Détail d'une recette](screenshots/detail-recette.png)

### Interface mobile responsive
![Menu burger](screenshots/menu-burger.png)
![Accueil mobile](screenshots/mobile-accueil.png)
![Producteurs mobile](screenshots/mobile-producteurs.png)
![Abonnements mobile](screenshots/mobile-abonnements.png)
![Connexion mobile](screenshots/mobile-connexion.png)
![Inscription mobile](screenshots/mobile-inscription.png)

## 📋 Description

Ce projet est un site complet permettant de gérer une AMAP de A à Z :
- 🛒 Gestion des paniers hebdomadaires (un brouillon préparé chaque jeudi, composé sur un étal des produits des fermes présentes)
- 👥 Gestion des adhérents, demandes et abonnements
- 💶 Prix du panier réglés par le bureau avec une date d'effet, calculés en un seul endroit du formulaire public au contrat PDF signé
- 🧾 Suivi de trésorerie : le cycle des chèques, de la pochette du trésorier à la remise à la ferme
- 🚜 Présentation des producteurs et des produits locaux
- 📅 Organisation des permanences de distribution et de l'émargement
- 📧 Communication avec les membres (newsletters, emails transactionnels)
- 🛡️ Journal d'audit des actions d'administration

## 🚀 Technologies utilisées

### Frontend
- **Next.js 16** (App Router) - Rendu côté serveur, sitemap et robots.txt natifs
- **React 19** - Interface utilisateur réactive
- **Lucide React** - Icônes modernes
- **CSS natif** - Variables CSS, design tokens, responsive (aucun framework utilitaire)
- **Tiptap 3** - Éditeur rich-text des newsletters (gras, italique, titres, listes, séparateur)
- **React Aria Components** - Liste de choix accessible au clavier pour désigner un adhérent (permanences)
- **isomorphic-dompurify** - Sanitisation XSS du contenu HTML externe
- **vanilla-cookieconsent 3** - Bandeau de consentement cookies conforme RGPD
- **Vitest 4** - Tests unitaires de la porte d'invitation, des données structurées et des design tokens

### Backend
- **Node.js 22 + Express 4** - API REST (modules ESM)
- **Prisma 7** (+ `@prisma/adapter-pg`) - ORM et migrations
- **PostgreSQL** - Base de données relationnelle
- **JWT + bcryptjs** - Authentification par cookie httpOnly, révocable
- **Zod 4** - Validation des entrées avec schémas centralisés
- **Helmet + express-rate-limit** - Headers de sécurité et limitation de débit
- **Puppeteer + Handlebars** - Génération de contrats PDF
- **Nodemailer + Brevo SMTP** - Envoi d'emails transactionnels et newsletters
- **isomorphic-dompurify** - Sanitisation XSS des contenus utilisateur envoyés par email
- **Vitest 4** - Tests unitaires, sans base ni réseau

### Horloge
- **Cloudflare Workers + Wrangler 4** - Déclencheur planifié qui réveille l'API chaque heure
- **node --test** - Garde-fous de configuration passés avant chaque déploiement

## 📁 Structure du projet

```
amap-website/
├── frontend/          # Application Next.js
│   ├── src/
│   │   ├── app/         # Pages, routes, sitemap.js, robots.js
│   │   │   └── admin/   # Espace d'administration (25 écrans)
│   │   ├── components/  # Composants (account, admin, auth, common, home, layout)
│   │   ├── constants/   # Association, abonnements, données structurées, icônes produits, recettes, nombres en toutes lettres
│   │   ├── contexts/    # Contextes React (Auth, Modal)
│   │   ├── hooks/       # Hooks personnalisés (useFocusTrap)
│   │   ├── lib/         # Utilitaires (api.js, inviteGate.js, logger.js, format.js, closures.js, memberSearch.js, producers.js)
│   │   ├── proxy.js     # Porte d'invitation, CSP nonce, HSTS, COOP, X-Frame-Options
│   │   └── styles/      # CSS (variables, globals, admin/, components/, public/)
│   ├── tests/unit/      # Vitest : porte d'invitation, SEO, design tokens, recherche d'adhérent
│   └── public/          # Assets statiques, llms.txt
│
├── horloge/           # Worker Cloudflare qui déclenche les jobs chaque heure
│   ├── src/index.js     # Un appel POST /api/jobs/tick, sans nouvelle tentative
│   ├── tests/unit/      # Garde-fous passés avant tout déploiement (node --test)
│   └── wrangler.toml    # Cron, aucune entrée publique
│
└── backend/           # API Express
    ├── src/
    │   ├── config/       # Chargement et contrôle de la configuration, adresse de contact, connexion Prisma / PostgreSQL
    │   ├── controllers/  # Logique métier (25 contrôleurs)
    │   ├── routes/       # Routes API
    │   ├── middlewares/  # Auth (cookie JWT), rôles, gestion d'erreurs, limiteurs de débit
    │   ├── services/     # Email, webhook Brevo, adresses écartées, diffusion des newsletters, contrats PDF, grilles tarifaires, recettes, audit, clôtures, absences des fermes, brouillon et étal du panier
    │   ├── jobs/         # 10 tâches planifiées et leur planificateur (scheduler.js)
    │   └── utils/        # Schémas Zod, erreurs HTTP, calcul des prix, calendrier, jetons de désabonnement
    ├── templates/        # Gabarits Handlebars des contrats PDF (légumes, autres contrats)
    ├── scripts/          # extractLogo.js
    ├── tests/            # Vitest : unit/, integration/, e2e/, fixtures/, helpers/
    └── prisma/
        ├── schema.prisma  # Modèle de données
        ├── seed.js        # Jeu de données d'exemple
        ├── seed-safe.js   # Seed non destructif
        ├── seed-demo.js   # Catalogue saisonnier francilien + fermes de démonstration
        └── migrations/    # 87 migrations
```

## 🛠️ Installation

### Prérequis
- Node.js 22 (version fixée par le champ `engines` du backend et de l'horloge, que Render respecte)
- PostgreSQL
- npm

### Étapes

1. **Cloner le projet**
```bash
git clone https://github.com/B-ludovic/amap-website.git
cd amap-website
```

2. **Installer toutes les dépendances**
```bash
npm run install:all
# Équivaut à npm install à la racine, dans frontend/ puis dans backend/
```

Les contrats PDF s'impriment avec `chrome-headless-shell`, le Chrome sans
fenêtre de Puppeteer, rangé dans `backend/.cache/puppeteer` (voir
`backend/.puppeteerrc.cjs`), pas dans le cache du dossier personnel. Il se
télécharge une fois :

```bash
cd backend && npx puppeteer browsers install chrome-headless-shell
```

3. **Configuration Backend**
```bash
cd backend
cp .env.example .env
```

Variables attendues dans `backend/.env` :

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Chaîne de connexion PostgreSQL |
| `PORT` | Port de l'API (défaut : `4000`) |
| `NODE_ENV` | `development` ou `production` |
| `JWT_SECRET` | Secret de signature des tokens d'authentification |
| `BREVO_SMTP_USER` | Login SMTP Brevo (Settings → SMTP et API) |
| `BREVO_SMTP_KEY` | Clé SMTP Brevo |
| `EMAIL_FROM` | Adresse d'expédition des emails |
| `CONTACT_EMAIL` | Adresse à laquelle les adhérents écrivent (formulaire de contact, six messages) |
| `FRONTEND_URL` | URL du frontend (liens dans les emails + origine CORS autorisée) |
| `BREVO_WEBHOOK_SECRET` | Laissez-passer du webhook Brevo (voir « Retours du relais ») |
| `JOBS_SECRET` | Laissez-passer de l'horloge des jobs (voir « L'horloge des jobs ») |
| `PUBLIC_API_URL` | Facultative. Adresse publique de l'API, pour l'en-tête de désabonnement en un clic |
| `PUPPETEER_DISABLE_SANDBOX` | Facultative. `true` si l'hébergeur refuse le bac à sable de Chromium |
| `CSRF_TOKEN_ENABLED` | Facultative. À ne poser qu'avec un jeton anti-CSRF réellement en place (voir plus bas) |

> `DATABASE_URL`, `JWT_SECRET` et `FRONTEND_URL` sont obligatoires : le serveur s'arrête au démarrage si l'une manque. `BREVO_SMTP_USER` et `BREVO_SMTP_KEY` bloquent le démarrage en production seulement — en développement, un avertissement signale ce qui ne partira pas. `BREVO_WEBHOOK_SECRET` et `JOBS_SECRET` ne bloquent jamais : leur absence est annoncée au démarrage, et la route qu'ils gardent refuse alors tout appel.

> `CSRF_TOKEN_ENABLED` existe pour arrêter une erreur précise : le cookie d'authentification en `SameSite=Lax` est aujourd'hui la seule défense anti-CSRF de l'application, et le serveur refuse de démarrer si on le passe en `None` ou `Strict` sans poser cette variable. La poser revient à déclarer qu'un double-submit cookie a été ajouté dans le même commit.

> `CONTACT_EMAIL` a un pendant côté site, `NEXT_PUBLIC_CONTACT_EMAIL`, qui doit porter la même adresse : l'une reçoit, l'autre affiche.

Puis initialiser la base :
```bash
npm run migrate            # npx prisma migrate dev
npm run seed               # optionnel : vide la base locale et la remplit d'exemples
# ou npm run seed:safe     # seed non destructif sur une base déjà remplie
# ou npm run seed:demo     # catalogue saisonnier + fermes de démonstration, sans rien effacer
```

> `npm run seed` refuse toute base qui n'est pas sur cette machine, et toute exécution avec `NODE_ENV=production`. Le mot de passe du compte admin est tiré à chaque passage et affiché une seule fois, à la fin.

4. **Configuration Frontend**

```bash
cd frontend
cp .env.example .env.local
```

Variables attendues dans `frontend/.env.local` :
```
NEXT_PUBLIC_API_URL=http://localhost:4000/api
NEXT_PUBLIC_CONTACT_EMAIL=...   # même adresse que CONTACT_EMAIL côté API
NEXT_PUBLIC_GA_ID=              # optionnel, ID Google Analytics
```

> `NEXT_PUBLIC_API_URL` doit inclure le suffixe `/api` : le client concatène directement les chemins de routes (`/auth/login`, `/producers`…).

> Les trois variables `INVITE_*` de `.env.example` restent commentées en local : décommentées, elles referment le site derrière la porte d'invitation (voir « Ouverture sur invitation »).

## 🏃 Lancement

### Mode développement

**Depuis la racine (recommandé) :**
```bash
npm run dev
# Lance le backend et le frontend en parallèle (concurrently)
```

**Ou manuellement :**

Terminal 1 - Backend :
```bash
cd backend
npm run dev
# API disponible sur http://localhost:4000/api
# Health check : http://localhost:4000/api/health
```

Terminal 2 - Frontend :
```bash
cd frontend
npm run dev
# Site disponible sur http://localhost:3000
```

### Mode production

```bash
# Backend
cd backend
npm run migrate:prod    # prisma migrate deploy
npm start

# Frontend
cd frontend
npm run build
npm start
```

## ☁️ Déploiement

Le projet est déployé en production sur :

- **Frontend → [Vercel](https://vercel.com)** : déploiement automatique depuis GitHub, HTTPS inclus.
  - URL : https://auxptitspois.fr
- **Backend + Base de données → [Render](https://render.com)** : service Web pour l'API Express et base PostgreSQL managée.
  - URL : https://api.auxptitspois.fr
- **Horloge des jobs → [Cloudflare Workers](https://workers.cloudflare.com)** : un déclencheur planifié qui réveille l'API chaque heure, sur le plan gratuit (voir « L'horloge des jobs »).

### Variables d'environnement à configurer

**Sur Render (backend) :**
```
DATABASE_URL=...           # copiée depuis la page Info de la base Render (voir ci-dessous)
JWT_SECRET=...
NODE_ENV=production
FRONTEND_URL=https://auxptitspois.fr
BREVO_SMTP_USER=...        # login SMTP Brevo (Settings → SMTP et API)
BREVO_SMTP_KEY=...         # clé SMTP Brevo
EMAIL_FROM=...             # adresse d'expédition, sur le domaine signé chez Brevo
CONTACT_EMAIL=...          # adresse de contact, identique à NEXT_PUBLIC_CONTACT_EMAIL
BREVO_WEBHOOK_SECRET=...   # laissez-passer du webhook (openssl rand -hex 32)
JOBS_SECRET=...            # laissez-passer de l'horloge des jobs (openssl rand -hex 32)
PUBLIC_API_URL=https://api.auxptitspois.fr/api   # suffixe /api compris
PUPPETEER_DISABLE_SANDBOX= # « true » seulement si Chromium refuse de démarrer
```

> `DATABASE_URL` est lue par deux programmes différents : l'API, à travers
> node-postgres (`pg` 8.23), et le moteur de migration de Prisma, que la Build
> Command lance avec `prisma migrate deploy`. Chacun interprète `sslmode` à sa
> façon : tout changement de ce paramètre se vérifie des deux côtés, par un build
> qui passe et par une page qui lit la base. Render donne deux URL. L'interne
> (hôte court, même région que le service) passe par son réseau privé, avec un
> TLS facultatif sur certificat auto-signé ; sans `sslmode`, node-postgres s'y
> connecte en clair, car il ne tente jamais TLS de lui-même. L'externe impose
> TLS. Piège : `pg` 8.23 lit `sslmode=require` comme `verify-full`, que le
> certificat auto-signé de l'URL interne fait échouer — l'API ne joint plus la
> base.

> `EMAIL_FROM` doit porter le domaine authentifié chez Brevo, celui dont les clés
> DKIM (`brevo1`/`brevo2._domainkey`) sont posées dans la zone : c'est
> l'alignement entre ce domaine et la signature qui fait passer DMARC. Une
> adresse `@gmail.com` est refusée d'office, Google n'autorisant personne à
> signer en son nom.

> `BREVO_WEBHOOK_SECRET` garde la route par laquelle Brevo raconte ce qu'il a
> fait de chaque message. Elle est nécessairement ouverte sur l'extérieur — Brevo
> n'a pas de compte sur le site — et Brevo ne signe pas ses appels : ce secret
> est la seule chose qui distingue son serveur de n'importe qui d'autre. C'est
> une valeur qu'on invente (`openssl rand -hex 32`) et qu'on recopie à
> l'identique dans la console Brevo. Sans elle, la route refuse tout et plus
> aucun rebond ne remonte ; l'écran de suivi le dit alors franchement plutôt que
> d'afficher zéro rebond, qui se lirait comme une bonne nouvelle. Voir « Retours
> du relais » ci-dessous pour le branchement.

> `JOBS_SECRET` garde `POST /api/jobs/tick`, la route que l'horloge externe
> appelle pour réveiller le serveur et lancer les jobs dus (voir
> « Automatisations »). Même principe que le webhook : une valeur inventée,
> recopiée à l'identique dans l'horloge, portée en `Authorization: Bearer`. Sans
> elle la route refuse tout, et les jobs ne tournent plus que lorsqu'un visiteur
> réveille le serveur.

> `PUBLIC_API_URL` ne sert qu'aux en-têtes de désabonnement des newsletters.
> Gmail et Yahoo affichent leur propre bouton « Se désabonner » et postent
> dessus sans que le message soit ouvert (RFC 8058), ce qui exige une adresse
> qui réponde à un POST — l'API, donc, pas le site Next.js. Sans elle rien ne
> casse : l'en-tête retombe sur la page `/desabonnement` et le bouton natif
> disparaît, en silence. C'est la variable qu'on oublie sans s'en apercevoir.

> La génération des contrats PDF démarre Chromium avec son bac à sable, qui
> confine le moteur de rendu au cas où une faille y serait exploitée. Si
> l'hébergeur ne l'autorise pas, le service se replie tout seul et l'écrit dans
> les logs (`[Contrat] Chromium n'a pas pu démarrer avec son bac à sable`). Poser
> alors `PUPPETEER_DISABLE_SANDBOX=true` pour lui éviter une tentative perdue
> avant chaque contrat.
>
> La page du contrat s'ouvre sans JavaScript et sans réseau : seul le `data:`
> passe (le logo), toute autre requête est refusée. Une ressource ajoutée au
> gabarit doit donc y entrer en `data:`.
>
> Ce message paraît pour tout échec de démarrage : lire sa cause. `Could not find
> chrome-headless-shell` ne vient pas du bac à sable mais d'un Chrome absent du
> serveur, que la Build Command doit télécharger (voir plus bas).

**Sur Vercel (frontend) :**
```
NEXT_PUBLIC_API_URL=https://api.auxptitspois.fr/api
NEXT_PUBLIC_CONTACT_EMAIL=...  # identique à CONTACT_EMAIL sur Render
NEXT_PUBLIC_GA_ID=...          # ID Google Analytics (ex: G-XXXXXXXXXX)

# Ouverture sur invitation — les trois ensemble, ou aucune (voir ci-dessous)
INVITE_EMAILS=bureau@auxptitspois.fr,tresorerie@auxptitspois.fr
INVITE_PASSWORD=...            # mot de passe commun aux invités
INVITE_SECRET=...              # clé de signature du laissez-passer (openssl rand -hex 32)
```

> Le cookie d'authentification est posé en `SameSite=Lax`. Une prévisualisation Vercel sur `*.vercel.app` est donc cross-site par rapport à l'API et perd la session : seuls les domaines listés dans les origines CORS (`auxptitspois.fr`, `www.auxptitspois.fr`, `FRONTEND_URL`, `localhost`) sont authentifiables.

> Sur Render en version gratuite, le backend se met en veille après 15 min d'inactivité. Première requête un peu lente, c'est normal.

### Ouverture sur invitation

Le site peut être mis en ligne sans être ouvert au public. Une porte se referme
alors devant toutes les URL : tant qu'elle n'est pas franchie, aucune page du
site n'est ni rendue ni envoyée au navigateur.

```
   requête sur n'importe quelle URL
              │
              ▼
          proxy.js ──── cookie « inviteAccess » présent, signé, non périmé,
              │         et adresse toujours sur la liste ?
              │
       non ───┴─── oui
        │            └──► la page demandée, telle quelle
        ▼
   réécriture vers /invitation
   (l'URL affichée ne bouge pas)
        │
        ▼
   modale « Accès sur invitation »
        │  POST /api/invitation  { email, mot de passe }
        ▼
   pose du cookie signé, valable 30 jours
        │
        ▼
   rechargement : le proxy laisse passer
```

Trois variables commandent l'ensemble, et c'est **la seule présence
d'`INVITE_EMAILS` qui ouvre ou ferme la porte** :

| Variable | Rôle |
|---|---|
| `INVITE_EMAILS` | Adresses invitées, séparées par des virgules. Absente ou vide : le site est public, la porte n'existe pas. |
| `INVITE_PASSWORD` | Le mot de passe, commun à tous les invités. |
| `INVITE_SECRET` | La clé qui signe le laissez-passer. `openssl rand -hex 32`. |

Poser la liste sans le mot de passe ou sans le secret **ferme** le site au lieu
de l'ouvrir : une configuration à moitié faite ne laisse entrer personne, et la
porte le dit franchement plutôt que de s'effacer.

Pour ouvrir le site à tous le jour du lancement, il suffit de supprimer
`INVITE_EMAILS` sur Vercel et de redéployer. Rien d'autre à défaire : `robots.txt`
et `sitemap.xml`, eux aussi réécrits vers la porte tant qu'elle est fermée,
redeviennent normaux d'eux-mêmes.

Retirer une adresse de la liste coupe son accès à la requête suivante, sans
attendre les 30 jours : l'appartenance à la liste est revérifiée à chaque
passage, pas seulement au moment de l'entrée.

Deux limites à connaître :

- La porte garde les **pages**, pas les fichiers déjà publics — images, polices,
  bundles JavaScript compilés. Ce sont des ressources sans données ; le contenu
  du site, lui, ne part jamais. Les vignettes de partage (`/opengraph-image`,
  `/twitter-image`) la franchissent aussi, exprès : sans elles, le lien envoyé à
  un invité s'afficherait avec un aperçu cassé, alors qu'elles ne montrent que le
  nom, la ville et l'heure de distribution.
- Le lien de désabonnement des newsletters (`/desabonnement`, présent dans chaque
  message et dans l'en-tête `List-Unsubscribe`) passe **aussi** par la porte.
  Tant que les seuls destinataires sont les invités, c'est sans conséquence. Avant
  d'écrire à des adhérents qui n'ont pas le mot de passe, il faut rouvrir ce
  chemin — sans quoi la désinscription devient impossible, ce qui est un
  manquement au RGPD et abîme la réputation d'envoi.

### Retours du relais (webhook Brevo)

Un envoi se passe en deux temps, et l'application ne connaissait que le premier.
Brevo accepte le message en quelques millisecondes — c'est la ligne `SENT` dans
`EmailLog` — puis met des secondes ou des heures à le remettre, ou à échouer. Une
boîte fermée depuis six mois passait donc pour servie : le mercredi, l'adhérente
ne recevait rien, et personne au bureau ne pouvait le savoir.

Le webhook rapporte ce second temps. À brancher une fois, dans la console Brevo,
**Transactional → Settings → Webhook**, en pointant sur :

```
https://api.auxptitspois.fr/api/emails/brevo
```

L'authentification est un secret partagé — la valeur de `BREVO_WEBHOOK_SECRET`,
inventée une fois (`openssl rand -hex 32`) et recopiée à l'identique des deux
côtés. Brevo ne signe pas ses appels : ce secret est la seule chose qui distingue
son serveur de n'importe qui d'autre. Il voyage dans un en-tête, sous l'une de
ces trois formes :

| Forme | Où la régler | Ce que Brevo envoie |
|---|---|---|
| **Authentification basique** (recommandé) | la console : URL `https://brevo:LE-SECRET@api.auxptitspois.fr/api/emails/brevo` | `Authorization: Basic …` — l'identifiant est ignoré, seul le mot de passe vaut preuve |
| Token | l'API Brevo seulement (`auth` de type `bearer`) | `Authorization: Bearer LE-SECRET` |
| En-tête libre | la console, si elle propose d'ajouter un en-tête | `X-Webhook-Secret: LE-SECRET` |

Le secret en paramètre d'URL (`?s=`) est refusé : les journaux d'accès de Render
et de tout proxy traversé gardent l'URL entière. Une URL `https://brevo:…@`
n'a pas ce défaut : Brevo en retire l'identifiant et le mot de passe pour les
mettre dans l'en-tête.

Événements à cocher : `delivered`, `soft_bounce`, `hard_bounce`, `blocked`,
`invalid_email`, `spam`, `deferred`, `unsubscribed`. Les ouvertures et les clics
sont inutiles ici — ils ne disent rien qu'on ait besoin de garder, et remplir la
base d'un événement par lecture n'apprendrait rien à personne.

Ce que chaque retour déclenche :

| Événement Brevo | Trace `EmailLog` | Effet |
|---|---|---|
| `delivered`, `deferred`, `soft_bounce` | le sort est noté | aucun — un rejet passager se résout tout seul |
| `hard_bounce`, `invalid_email`, `blocked` | le sort est noté | l'adresse entre dans `EmailSuppression` : plus aucun envoi |
| `spam`, `unsubscribed` | le sort est noté | la lettre d'information est coupée, les messages du contrat continuent |

La plainte pour spam ne coupe pas tout, et c'est délibéré : l'adhérent a un
contrat en cours, l'avis d'encaissement de son chèque doit continuer d'arriver. Il s'est
plaint de la lettre d'information, c'est elle qu'on arrête.

Tout se lit ensuite dans **Administration → Suivi des emails**, où les adresses
écartées se remettent en circulation d'un bouton, une fois l'adresse corrigée avec
l'adhérent. Le geste est journalisé : réactiver à répétition une adresse qui
rebondit abîme la réputation du domaine, et il faut pouvoir dire qui l'a fait.

> La jointure entre l'événement et la trace se fait sur le `Message-ID`. Si le
> relais le réécrit en chemin, la trace reste « en attente » mais l'adresse, elle,
> est bien traitée — l'écran affiche alors des adresses écartées sans que les
> lignes correspondantes changent d'état. C'est dégradé, jamais cassé.

### Migrations de base au déploiement

Rien dans le dépôt ne joue les migrations tout seul : `npm start` lance le
serveur, sans plus. C'est la **Build Command** de Render qui doit s'en charger,
et elle doit contenir les deux gestes, dans cet ordre :

```
npm install && npx puppeteer browsers install chrome-headless-shell && npx prisma generate && npx prisma migrate deploy
```

`npx puppeteer browsers install chrome-headless-shell` télécharge le Chrome des
contrats PDF dans `backend/.cache/puppeteer`, à l'intérieur du projet : Render
n'emporte pas le cache du dossier personnel (`/opt/render/.cache`) du build
jusqu'au serveur, et un Chrome rangé là rend chaque PDF en erreur 500
(`Could not find chrome-headless-shell`). La commande est explicite : puppeteer
ne télécharge Chrome qu'au moment où son paquet s'installe, ce qu'un
`npm install` sur des dépendances déjà en place ne refait pas.

C'est `chrome-headless-shell` et non Chrome complet, et un contrat à la fois
(`renderPdf`) : l'instance plafonne à 512 Mo pour le serveur et ses Chromium
réunis, et deux Chrome complets lancés ensemble la dépassent. La file garde
quatre rendus au plus (un en cours, trois en attente) et un seul par compte :
au-delà, l'API répond 503 avec `Retry-After`, ou 429 au compte qui a déjà un
contrat en préparation. Le contrat d'un client qui a fermé la connexion est
sauté s'il attendait, arrêté avant l'impression s'il était en cours.

`prisma generate` régénère le client à partir du schéma ; `prisma migrate deploy`
applique au schéma de la base les migrations qui n'y sont pas encore. Sans le
second, le serveur démarre contre une base d'un schéma antérieur — et comme
Prisma énumère les colonnes au lieu d'écrire `SELECT *`, Postgres répond que la
colonne n'existe pas et l'écran concerné rend 500. Ce n'est pas une
fonctionnalité en moins, c'est un écran cassé.

> Render construit d'abord et bascule le trafic ensuite : pendant une minute ou
> deux, l'ancienne instance tourne contre le nouveau schéma. Une migration qui
> **ajoute** des colonnes traverse cette fenêtre sans rien casser — du code qui
> les ignore s'accommode de leur présence. Une migration qui en **supprime** une
> fait rendre 500 à l'ancien code pendant ce court moment, le temps de la
> bascule. Déployer une suppression de colonne à une heure creuse suffit ; la
> parade orthodoxe, qui consiste à déployer le code puis la migration en deux
> fois, coûte plus cher qu'elle ne rapporte à cette échelle.

## ✨ Fonctionnalités principales

### Pour les adhérents
- Inscription, connexion, réinitialisation de mot de passe, vérification d'email (avec renvoi possible de l'email de confirmation)
- Demande d'abonnement en ligne (formule annuelle ou découverte, petit ou grand panier, tarif normal ou solidaire, règlement en 1, 2 ou 4 chèques) avec les montants exacts affichés avant l'envoi ; la période et le prix suivent le calendrier des adhésions, et le lien de l'email de renouvellement pré-remplit la demande
- Chaque autre contrat (épicerie, œufs, et ceux que l'équipe crée) rempli depuis l'espace adhérent, à sa propre page, une fois la demande acceptée et la saison ouverte : une quantité par produit et par livraison à venir, totaux par date et du contrat, règlement par chèques, en 1 ou 2 fois (le virement y est annoncé « bientôt disponible »), le 2e un mois après la première livraison, aux montants annoncés avant la signature ; le contrat rempli se relit en aperçu, se signe d'une case « J'ai lu le contrat et je l'accepte » et d'un bouton, et la signature, horodatée, le valide avec son numéro et ses règlements, récapitulatif par email ; l'espace le montre ensuite, payé ou en attente de paiement, numéro, règlements (montant, état, date) et détail par livraison compris, jusqu'à sa dernière livraison, avec son contrat PDF à télécharger ; renvoyé en correction par l'équipe, il s'y rouvre prérempli et se signe à nouveau sous le même numéro ; un avis par email précède de 30 jours chaque livraison commandée et le 2e règlement
- Demande pour un autre contrat, faite depuis l'espace adhérent, saison ouverte ou non, retirée tant que l'équipe n'a pas décidé, refaite après un refus ; un email à chaque réponse de l'équipe (à l'étude, acceptée, refusée) ; l'accord vaut pour une seule saison ; une personne au tarif solidaire n'a ni formulaire ni bouton, elle est invitée à écrire à l'équipe
- Consultation du panier de la semaine avec horaire et adresse de retrait
- Suggestions et recherche de recettes basées sur les légumes du panier
- Proposition pour les permanences de distribution, validée ou refusée par l'équipe, avec désistement encadré
- Visualisation des producteurs partenaires et de leurs fermes
- Gestion du profil
- Export des données personnelles (RGPD art. 20)
- Suppression du compte (RGPD art. 17)

### Pour les administrateurs
Espace dédié de 25 écrans, pagination unifiée sur toutes les listes :
- **Demandes d'abonnement** : période et nombre de distributions fixés à l'envoi, validation (refusée en cas de chevauchement avec un contrat de l'adhérent ou de période finie), refus, rattachement au compte utilisateur, génération du contrat PDF pré-rempli (Puppeteer + Handlebars)
- **Abonnements** : activation, résiliation
- **Contrats** : les contrats en plus des légumes (épicerie, œufs, et ceux que l'équipe crée), chacun avec son nom, le type de produits qu'il imprime, le préfixe de ses numéros et sa ferme, sa page dans l'espace adhérent tirée du nom à la création et figée ensuite ; créé éteint, montré aux adhérents d'un bouton, éteint de même sauf saison ouverte, supprimé tant qu'il n'a aucune saison ; la ferme se fige à la première commande, le type de produits et le préfixe au premier contrat numéroté. Les saisons de chaque contrat (ferme du contrat, bénéficiaire et nombre maximum de règlements, 1 ou 2, dates de livraison, produits par famille et leurs prix), une seule ouverte à la fois par contrat. Les demandes des adhérents, avec le nombre de demandes en cours par contrat, une pastille au menu pour celles en attente et un email à la boîte de l'AMAP pour chacune, à mettre à l'étude, accepter ou refuser (décision définitive, acceptation et refus au journal d'audit, accord valable pour la saison ouverte ou la prochaine à ouvrir, échu à sa fermeture), avec le badge « Solidaire » (contrat légumes au tarif solidaire en cours ou à venir) et une note interne. Trois écrans par saison : la saison elle-même ; ses contrats, validés à la signature de l'adhérent (numéro et règlements posés à la signature, 2e règlement un mois après la première livraison, signature horodatée et au journal d'audit, avis à la boîte de l'AMAP), avec un badge payé ou en attente de paiement déduit du pointage, règlements pointés un par un dans la fiche — chèque attendu → en main → remis à la ferme, virement attendu → reçu, d'un clic, toute autre correction sous mot de passe, chaque geste au journal d'audit —, renvoi en correction sous mot de passe (saison ouverte, aucune livraison passée ni règlement pointé ; règlements attendus effacés et recréés à la nouvelle signature, même numéro, prix du jour) et annulation sous mot de passe (règlements attendus annulés, les autres laissés à l'équipe, accord de la saison tombé), chacun avec un email à l'adhérent, contrat PDF du contrat validé à télécharger : texte du contrat de la ferme, ferme décrite par sa fiche (rue, exploitant·e, SIRET, mention bio selon la certification), produits commandés par famille, quantités par livraison au prix du jour de la signature, case du nombre de chèques cochée, aucune pour un virement ; et le récapitulatif de ce que la ferme livre à chaque date, contrats validés seuls, téléchargeable en CSV
- **Fermetures** : fermetures collectives de l'AMAP (limite 3 semaines/an) avec newsletter automatique, contrôle de collision avec les permanences existantes
- **Panier hebdomadaire** : composition sur un étal des produits des fermes présentes ce mercredi, rangés par saison, avec un champ libre ; publication avec ou sans courriel, chaque abonné recevant la liste de sa formule (envoi par batch) ; duplication vers un autre mercredi
- **Distribution** : liste d'émargement, pointage optimiste des retraits, recherche instantanée d'un adhérent, note par adhérent, statistiques, export CSV généré par le serveur (compatible Excel, UTF-8 BOM) et tracé au journal d'audit
- **Permanences** : création, duplication, propositions des adhérents à accepter ou refuser, gestion des bénévoles inscrits
- **Producteurs / Produits** : fiches fermes détaillées (commune, distance au point de retrait, certification, détail libre type « Surface : 4 hectares », année d'entrée dans l'AMAP, site ou réseau en http(s) seulement ; rue, exploitant·e et SIRET imprimés sur les autres contrats, rue et SIRET jamais sur la page publique, exploitant·e seulement pour la ferme principale), une case « Ferme principale » qui met une seule ferme en tête de la page des producteurs, en grand avec son exploitant·e, les autres en cartes (cocher une ferme décoche la précédente), saisonnalité des produits, tailles de panier éligibles, déclaration des absences d'une ferme (ses produits ne sont pas proposés sur l'étal le temps de l'absence)
- **Candidatures de fermes** : traitement des candidatures avec emails d'acceptation/refus
- **Communication** : newsletters rich-text (Tiptap), envoi groupé, programmation, brouillons
- **Trésorerie** : tous les chèques et virements, légumes et autres contrats, par mois d'encaissement — chèque en main → remis à la ferme, ou rejeté, ou rendu ; virement attendu → reçu, ou manquant, ou annulé —, avec les mêmes libellés que sur la fiche d'abonnement, où un bouton remet à la ferme tous les chèques en main d'un contrat et où chaque virement se pointe reçu d'un clic. Un contrat légumes se règle tout en chèques ou tout en virements, en 1, 2 ou 4 fois sur le même calendrier ; l'échéancier des virements l'active, seul un virement reçu compte dans le réglé, et l'IBAN de la ferme se remet en dehors du site. Un filtre par contrat (légumes, puis chaque autre contrat à son nom) règle les chiffres et la liste ; les chèques des autres contrats naissent attendus à la signature du contrat, passent annulés avec leur contrat s'ils sont encore attendus, et un bouton par saison remet à la ferme tous ses chèques en main, sauf ceux d'un contrat annulé
- **Tarifs** : prix du panier à la semaine, programmés à une date d'effet avec l'aperçu de chaque formule avant et après, historique des prix et nombre de contrats rattachés à chacun
- **Messages** : boîte de réception du formulaire de contact (lu / non-lu / archivé)
- **Suivi des emails** : ce qui est parti et ce que le relais en a fait (remis, rejeté, signalé indésirable), adresses écartées des envois après un rejet définitif et remise en circulation d'un bouton — voir « Retours du relais » plus haut
- **Utilisateurs** : gestion des comptes et des rôles
- **Journal** : journal d'audit des actions sensibles, filtrable par sévérité
- **Paramètres** : suppression des jeux de données d'exemple (producteurs, produits, points de retrait marqués comme exemples), action irréversible et journalisée
- **Tableau de bord** : statistiques de l'association
- **Aide** : guide d'utilisation intégré, écran par écran, à destination des bénévoles du bureau

### Automatisations
Dix tâches planifiées, orchestrées par `backend/src/jobs/scheduler.js`. Chacune
déclare sa période (15 minutes, une heure ou un jour), et la table `JobRun` tient
le cahier de bord : la dernière exécution de chaque job, son statut et son
éventuel message d'échec. Trois portes mènent au planificateur, qui pose à
chaque fois la même question au cahier — quel job n'a pas tourné depuis sa
période ? :

- **le démarrage du serveur** : sur Render gratuit, chaque réveil rattrape ce qui est dû ;
- **une minuterie de 15 minutes**, tant que le serveur est éveillé ;
- **`POST /api/jobs/tick`**, appelée chaque heure par une horloge externe qui réveille le serveur endormi.

Un job est pris par compare-and-set en base avant de tourner : deux passages
croisés, ou deux instances, ne le lancent jamais deux fois. La route répond 500
quand un job a échoué, pour que l'horloge le signale. Pour savoir où en est
chaque job :

```sql
SELECT name, status, "startedAt", "finishedAt", error FROM "JobRun" ORDER BY name;
```

Les dix tâches :
- **Rappel de renouvellement** : à partir du 1er décembre, email aux abonnés dont le contrat finit le 31 décembre, avec un lien vers une demande pré-remplie pour l'année suivante, sauf s'ils ont déjà renouvelé (une seule fois par abonnement, voir « Calendrier des adhésions »)
- **Clôture des abonnements échus** : passage en `EXPIRED` des contrats arrivés au terme, avec email d'avis — sauf pour les contrats échus depuis plus de 7 jours, clôturés en silence, et pour qui a déjà un contrat qui prend la suite
- **Rappel de permanence** : trois jours avant, à partir de 9 h (Europe/Paris), chaque bénévole confirmé reçoit la date, l'horaire et les consignes de l'équipe, tant qu'il peut encore se désister en ligne ; un passage manqué se rattrape jusqu'à la veille. Rien pour qui vient de recevoir sa confirmation ; un changement de jour donne lieu à un nouveau rappel
- **Avis d'encaissement** : l'abonné légumes est prévenu 30 jours avant le mois où la ferme encaisse son chèque, ou avant celui où son virement est attendu
- **Avis des autres contrats** : 30 jours avant chaque livraison d'un autre contrat validé, l'adhérent en reçoit le détail, avec le règlement qui l'accompagne ; un autre avis précède le 2e règlement, chèque en main ou remis, ou virement attendu. Rien pour ce que l'email de la signature vient d'annoncer ; une ligne `ExtraContractDeliveryReminder` posée avant l'envoi empêche le doublon, et un envoi raté se retente au passage suivant
- **Purge RGPD** : suppression définitive des comptes supprimés depuis 90 jours et des inscriptions non vérifiées depuis 30 jours, en transaction et sur prédicat relationnel (un compte restauré entre-temps échappe à la purge) ; un compte purgé qui a eu un contrat laisse une fiche de preuve (`AccountArchive`), effacée cinq ans après la plus tardive de sa suppression et de la fin de son dernier contrat, et les fiches échues partent au même passage ; chaque passage est consigné au journal d'audit, même quand il n'a rien purgé. Seul job qui détruit, elle attend une heure après chaque déploiement (repéré par `RENDER_GIT_COMMIT`), le temps de vérifier la version mise en ligne — un simple réveil, lui, ne la retient pas
- **Brouillon du panier** : chaque jeudi à 2h (Europe/Paris), un brouillon vide pour la distribution du mercredi suivant, rattrapé les autres jours s'il manque, sauté si une fermeture couvre la semaine
- **Reprise d'annonce de panier** : une notification de publication interrompue en plein envoi (redéploiement, crash) est terminée au redémarrage, sans doubler les adresses déjà servies
- **Newsletters programmées** : envoi de celles dont l'heure est passée, avec garde-fou contre l'envoi en rafale de textes périmés après un long arrêt du serveur
- **Drapeaux orphelins** : les verrous d'envoi laissés levés par un processus mort sont relâchés, pour que l'envoi concerné puisse être retenté

> Sans horloge externe, rien ne casse mais tout attend un visiteur : sur Render
> gratuit, le serveur s'endort après 15 minutes sans trafic, et les jobs dus ne
> partent qu'au réveil suivant. C'est l'horloge qui tient les promesses datées —
> l'effacement à 90 jours annoncé à qui supprime son compte, l'heure d'une
> newsletter programmée.

#### L'horloge des jobs

Le dossier `horloge/` contient un Worker Cloudflare qui appelle
`POST /api/jobs/tick` chaque heure à :07 (UTC). Un seul appel par passage, sans
nouvelle tentative : un passage manqué est rattrapé au suivant, puisque le
cahier de bord sait ce qui reste dû. Cloudflare plutôt que GitHub Actions, dont
les conditions excluent les usages sans rapport avec la production, les tests,
le déploiement ou la publication du projet, et qui désactive les workflows
planifiés d'un dépôt public après 60 jours sans activité. Et plutôt que
cron-job.org, qui coupe la connexion à 30 secondes quand Render met une minute à
se réveiller.

Ce qui empêche une facture ou un emballement :

- **Le plan gratuit Workers ne facture rien.** Au-delà d'une limite, l'appel échoue au lieu de coûter. Seul l'abonnement Workers Paid (5 $ par mois minimum) ouvre la facturation : ne pas y souscrire pour ce Worker.
- **`npm run deploy` passe d'abord les garde-fous** de `horloge/tests/unit/garde-fous.test.js` : ils refusent tout cron plus fréquent qu'une fois par heure, toute adresse publique (`workers_dev`, `preview_urls`, routes), tout gestionnaire HTTP, tout environnement secondaire et toute nouvelle tentative.
- **Les volumes** : 24 invocations par jour sur 100 000 gratuites, et environ 200 h d'éveil Render par mois sur les 750 gratuites du workspace.
- **Même une horloge emballée ne multiplie rien côté API** : chaque job est pris par compare-and-set et ne part qu'une fois par période, quel que soit le nombre d'appels.

Mise en service, une fois `JOBS_SECRET` posée sur Render et l'API déployée :

```bash
cd horloge
npm install
npx wrangler login                    # ouvre le navigateur, compte Cloudflare
npm run deploy                        # garde-fous, puis déploiement
npx wrangler secret put JOBS_SECRET   # la même valeur que sur Render
```

Tant que le secret n'est pas posé, le Worker s'arrête avant d'appeler l'API :
aucun réveil inutile de Render. Ne jamais modifier le cron depuis le tableau de
bord Cloudflare : aucun garde-fou ne le verrait, et le prochain `npm run deploy`
l'écraserait.

Pour suivre les passages : `npm run logs` en direct, ou le tableau de bord
Cloudflare (Workers → `aux-ptits-pois-horloge` → Logs, trois jours d'historique).
Un passage en échec y apparaît en erreur ; le détail, job par job, est dans
`JobRun`.

### Calendrier des adhésions
Le serveur décide seul de ce qui se demande et pour quelle période ; le navigateur affiche ce qu'il en reçoit, sans calculer ni date, ni nombre de semaines, ni prix. La règle tient dans `backend/src/utils/subscriptionCalendar.js`, lue au jour civil de Paris :
- **Annuel** : il couvre l'année civile. Demandé en décembre, il vaut pour l'année suivante au plein tarif (1er janvier → 31 décembre, 49 distributions). Demandé de janvier à novembre, c'est un prorata : du premier mercredi strictement après l'envoi jusqu'au 31 décembre, en comptant les mercredis moins les fermetures déjà déclarées, au plus 49. S'il ne reste aucune distribution, il rouvre le 1er décembre
- **Découverte** : elle se demande du 1er au 30 septembre, pour une distribution du 1er octobre au 31 décembre (12 distributions). Hors de cette fenêtre, le serveur refuse la demande (409) et annonce la prochaine ouverture
- **Période fixée à l'envoi** : chaque `SubscriptionRequest` porte `contractStart`, `contractEnd`, `deliveredWeeks` et la grille en vigueur à `contractStart`, lue à l'envoi (`pricingGridId`). L'approbation crée le contrat de cette période, au prix de cette grille, et garde le lien vers la demande (`Subscription.requestId`). Elle refuse une demande dont la période est finie, ou un adhérent qui a déjà un contrat en attente ou actif sur la même période
- **Route publique** `GET /api/subscription-requests/calendar` : pour chaque formule, ouverte ou non, sa période, son nombre de distributions et ses prix par taille, ou sa date d'ouverture. Le formulaire de demande et la vitrine la lisent
- **Renouvellement** : dès le 1er décembre à minuit (Paris), chaque contrat actif qui finit le 31 décembre reçoit une fois l'email « Continuer avec Aux P'tits Pois en N+1 », sauf si l'adhérent a déjà une demande ou un contrat qui commence en janvier suivant ou après. Le bouton ouvre `/demande-abonnement?type=ANNUAL&size=SMALL|LARGE&pricing=NORMAL|SOLIDARITY&payment=1|2|4`, pré-rempli avec la formule du contrat ; `payment` vient de la demande d'origine et manque pour un contrat saisi par l'administration
- **Vitrine** : la page Nos abonnements grise une formule fermée en annonçant sa fenêtre, et affiche dès décembre les prix et la saison de l'année vendue ; ses données structurées déclarent une formule fermée `OutOfStock` jusqu'à sa réouverture (`availabilityStarts`)
- **Contrat pas encore commencé** : il ne reçoit pas les annonces de panier de l'année qui finit, et l'espace adhérent l'affiche à part (« Mon prochain contrat »)

### Tarification & contrats
Le prix d'un contrat ne s'écrit nulle part à la main : il se déduit de deux nombres, le prix hebdomadaire du panier et le nombre de semaines réellement livrées.
- **Registre des prix** (`PricingGrid`) : une ligne par jeu de prix, petit et grand panier en euros par semaine, avec sa date d'effet à minuit heure de Paris. On ajoute des lignes, on n'en modifie aucune. La migration crée la grille d'origine, 19 € et 29,80 €, datée de 2000
- **Écran Tarifs** (`/admin/tarifs`) : le bureau programme de nouveaux prix à une date d'effet, au plus tôt le lendemain, avec l'aperçu de chaque formule avant et après, et peut retirer des prix programmés tant qu'aucun contrat ni aucune demande ne les utilise. Ajout et retrait demandent le mot de passe et passent au journal d'audit
- **Un contrat garde son prix** : il est rattaché à la grille dont il est issu (`Subscription.pricingGridId`, suppression de la grille refusée tant qu'un contrat ou une demande l'utilise), et son PDF réimprimé lit cette grille, pas celle du jour. Un nouveau prix ne réécrit jamais un contrat existant
- **Quelle grille pour quel contrat** : la grille en vigueur à sa date de début. Pour un contrat issu d'une demande, c'est le premier jour de la période fixée à l'envoi : une demande de décembre prend la grille du 1er janvier. Elle est lue à l'envoi et gardée sur la demande : des prix programmés ensuite ne changent ni le prix affiché ni celui du contrat. La règle tient dans `backend/src/services/pricingGrid.service.js`, et une date sans grille en vigueur est refusée (400), dès l'envoi pour une demande
- **Calcul** dans `backend/src/utils/subscriptionPricing.js` : 49 livraisons pour l'annuel et 12 pour la découverte, fermetures de l'AMAP déjà déduites ; un prorata porte son propre nombre (`deliveredWeeks`, sur la demande puis sur le contrat), que le prix, le PDF et le décompte des retraits lisent
- **Tarif solidaire** : l'adhérent règle 20 % du total, les 80 % restants étant pris en charge par le Secours Catholique — c'est cette part réellement due qui est imprimée sur le contrat
- **Règlement en 1, 2 ou 4 chèques** : les premiers chèques sont arrondis à l'euro, le dernier est obtenu par soustraction et absorbe la monnaie, ce qui garantit que la somme des chèques égale exactement le prix
- Le serveur expose la grille du jour (`GET /api/subscriptions/pricing` : prix, ventilation en chèques, tarif solidaire) et le calendrier, qui donne les mêmes montants pour la période de chaque formule ouverte : le formulaire public affiche ceux du calendrier au lieu de recopier les nombres
- Côté vitrine, `frontend/src/lib/pricing.js` lit la grille et le calendrier, avec cinq minutes de cache, pour la page Nos abonnements et les données structurées SEO (`OfferCatalog`) : une formule ouverte au plein tarif prend les prix du calendrier (en décembre, ceux de l'année suivante), les autres ceux de la grille du jour. Sans grille, la page n'affiche aucun prix ; sans grille ou sans calendrier, aucune offre n'est publiée. `frontend/src/constants/subscriptions.js` décrit les formules sans aucun prix

### Recettes & Cuisine
- Recettes en base, 100 écrites à la main et versées par migration, servies sans appel externe ni traduction ; seules les recettes publiées sont servies
- Recherche par mots dans le titre et les ingrédients, sans accent ni pluriel, les titres qui portent tous les mots en tête
- Suggestions du panier et pastilles : en tête les recettes qui utilisent le plus de produits demandés
- Pilules légumes saisonnières cliquables (Printemps / Été / Automne / Hiver) avec icônes SVG OpenMoji
- Pages dédiées avec liste et détail des recettes
- **Photo d'une recette** : elle ne passe par aucun service externe. `npm run photo:recette -- photo.jpg 12` (dans `frontend/`) la redresse, la recadre en 1200 × 900, la convertit en WebP sans aucune métadonnée (position GPS comprise) et l'écrit dans `frontend/public/images/recettes/12.webp` ; une photo HEIC s'exporte d'abord en JPEG. On commite, on déploie, puis l'équipe coche « Photo en ligne » sur la recette n° 12. Une photo qui ne se charge pas laisse sa place à la vignette à pictogramme

### Design & Sécurité
- Design responsive (desktop, tablet, mobile), design tokens centralisés dans `frontend/src/styles/variables.css`
- **Démarrage bloquant sur configuration incomplète** : sans `DATABASE_URL`, `JWT_SECRET` ou `FRONTEND_URL`, le serveur refuse de démarrer au lieu de répondre 200 sur `/api/health` en ratant toutes les connexions ; les identifiants SMTP sont exigés en production et avertis bruyamment en développement
- **Base chiffrée au repos** par l'hébergeur : AES-256 sur la base Render, réplicas et sauvegardes compris, sauvegardes stockées dans la même région ; leur durée de rétention dépend du plan, et le plan Free n'en fait aucune
- **Authentification par cookie `httpOnly`** (`SameSite=Lax`, `Secure` en production, 7 jours), invisible du JavaScript client
- **Révocation de session** : un compteur `tokenVersion` en base invalide instantanément tous les tokens émis (déconnexion, réinitialisation de mot de passe, suppression du compte) ; le rôle et l'état du compte sont relus en base à chaque requête, si bien qu'un changement de rôle prend effet dès la requête suivante sans fermer la session
- Protection des routes par rôle (MEMBER, VOLUNTEER, ADMIN)
- **Protection CSRF** par `SameSite=Lax`, corps JSON exclusif (100 ko max) et liste blanche d'origines CORS explicite
- Rate limiting différencié : global (300/15 min), authentification (10/15 min), formulaires publics (10/15 min), génération PDF (5/min), routes admin (200/15 min), envoi de newsletter (5/h), paiements (20/15 min), désabonnement (60/15 min), webhook Brevo (2 000/15 min) ; chaque blocage est signalé dans les logs, une fois par adresse et par fenêtre
- Headers sécurisés côté API (Helmet.js) et sanitisation XSS (DOMPurify) côté back ; côté front, aucun HTML brut, React échappe tout le texte affiché
- **CSP nonce-based** via le proxy Next.js (`script-src 'nonce' 'strict-dynamic'`, `'unsafe-eval'` retiré en production)
- **HSTS** (`max-age=31536000; includeSubDomains; preload`), **COOP** (`same-origin`), **X-Frame-Options** (`DENY`), `nosniff`, `Referrer-Policy`
- JSON-LD sécurisé : échappement `<`, `>`, `&` dans les scripts structurés
- **Journal d'audit** : 79 actions tracées — gestes d'administration, réauthentifications ratées, passages de la purge RGPD — avec acteur, cible, IP, détails JSON et sévérité CRITICAL / IMPORTANT ; l'échec du log ne fait jamais échouer l'action métier. Chaque action est aussi écrite dans les logs du serveur, réduite à ses identifiants : l'email, le libellé et les détails restent en base
- Visiteurs anonymes : pas de requête `/auth/me` (flag `localStorage`) → zéro 401 en console
- Erreurs API remontées telles quelles à l'utilisateur, y compris l'échec réseau (« Serveur injoignable »)
- Gestion du consentement cookies conforme RGPD (vanilla-cookieconsent) : Google Analytics n'est chargé qu'après accord, choix modifiable sur `/cookies`
- SEO : sitemap, robots.txt (`/admin`, `/api`, `/auth` et `/compte` exclus ; robots IA nommément autorisés sur le contenu public), `generateMetadata` dynamique sur les recettes, lazy loading images, `llms.txt` à destination des moteurs IA
- JSON-LD ancré à Clamart (`frontend/src/constants/structuredData.js`) : NGO + LocalBusiness avec adresse, géolocalisation, horaires de distribution et communes desservies, FAQPage, ItemList producteurs, OfferCatalog des abonnements — rien n'y est annoncé que la base ne confirme

## 📊 Base de données

Le schéma Prisma comprend :

**Adhérents & abonnements**
- **User** - Utilisateurs (MEMBER, VOLUNTEER, ADMIN), suppression logique et `tokenVersion`
- **SubscriptionRequest** - Demandes d'abonnement, avec la période, le nombre de distributions et la grille tarifaire fixés à l'envoi
- **Subscription** - Abonnements (ANNUAL / DISCOVERY, SMALL / LARGE, tarif NORMAL / SOLIDARITY), nombre de distributions payées et lien vers la demande d'origine
- **PricingGrid** - Registre des prix du panier, une ligne par date d'effet, à laquelle chaque demande et chaque contrat sont rattachés
- **ExtraContract** - Contrat en plus des légumes (épicerie, œufs, …) : nom, type de produits imprimé, page tirée du nom (slug), préfixe des numéros, ferme, montré aux adhérents ou éteint
- **ExtraContractRequest** - Demande d'un adhérent pour un autre contrat, une ligne par personne et par contrat (en attente, à l'étude, acceptée, refusée), rattachée une fois acceptée à la saison de son accord ; tenue à part de `Subscription`, que le reste du site lit comme le contrat légumes
- **ExtraContractSeason** / **ExtraContractDate** / **ExtraContractProduct** - Saison d'un autre contrat, avec la ferme de ce contrat (brouillon, ouverte ou fermée), ses dates de livraison et ses produits avec leur prix
- **ExtraContractOrder** / **ExtraContractOrderLine** - Contrat d'un adhérent sur une saison (validé à la signature, en correction ou annulé ; en attente, refusé ou retiré pour les commandes d'avant la signature), numéro posé à la signature et gardé en correction, moyen et nombre de règlements choisis avant la signature, signature, renvoi et annulation horodatés, et ses lignes, une par produit et par livraison, chacune avec le prix copié à la signature
- **ExtraContractPayment** - Règlement d'un contrat validé, par chèque ou par virement selon le contrat : le 1er lié à la première livraison commandée, le 2e à sa propre date (une contrainte impose l'un ou l'autre) ; attendu, puis en main et remis à la ferme pour un chèque, reçu pour un virement, ou rejeté, manquant, rendu, annulé ; encore attendu, il passe annulé avec son contrat et s'efface au renvoi en correction
- **ExtraContractDeliveryReminder** - Avis envoyé 30 jours avant une livraison, une ligne par commande et par livraison, posée avant l'envoi pour empêcher le doublon
- **SubscriptionPause** - Pauses posées avant le retrait de la fonction, gardées en base : aucun écran ni job n'en crée plus
- **AmapClosure** - Fermetures collectives (limite 3 semaines/an)
- **Payment** - Suivi des paiements (statut, méthode)

**Paniers & distribution**
- **WeeklyBasket** / **WeeklyBasketItem** - Paniers hebdomadaires et leur contenu figé
- **WeeklyPickup** - Suivi des retraits (émargement)
- **PickupLocation** - Points de retrait
- **Shift** / **ShiftVolunteer** - Permanences et bénévoles inscrits

**Catalogue**
- **Producer** - Producteurs locaux (certification, détails de la ferme, site ou réseau, ferme principale ; rue, exploitant·e et SIRET pour les contrats)
- **ProducerAbsence** - Absences déclarées d'une ferme, dont les produits ne sont pas proposés sur l'étal pendant la période
- **Product** - Produits, saisons et tailles de panier éligibles
- **ProducerInquiry** - Candidatures de producteurs
- **Recipe** - Recettes : étapes et ingrédients en JSON, publiées ou en brouillon

**Administration**
- **Newsletter** - Communications (type, cible, programmation)
- **ContactMessage** - Messages de contact
- **AuditLog** - Journal d'audit des actions d'administration
- **EmailLog** - Trace de chaque message sortant : l'enveloppe, jamais le corps. `status` dit s'il a été confié au relais, `delivery` ce que le relais en a fait ensuite
- **EmailSuppression** - Adresses écartées des envois après un rejet définitif
- **JobRun** - Cahier de bord des tâches planifiées : dernière exécution, statut, erreur, et version en ligne pour le délai de la purge RGPD
- **AccountArchive** - Preuve d'un compte purgé qui a eu un contrat : nom, courriel, CGU acceptées, contrats et règlements, effacée cinq ans après ; aucun écran ne la lit
- **ThemeConfig** - Table héritée de l'ancien système de thèmes saisonniers, plus lue par l'application

## 🎨 Personnalisation

Les couleurs, espacements et typographies sont centralisés en design tokens dans `frontend/src/styles/variables.css`. Une modification de palette se fait à cet endroit et se propage à tout le site : aucun style n'est écrit en dur dans les composants.

Le site n'utilise aucun framework CSS utilitaire — uniquement du CSS natif organisé par écran dans `frontend/src/styles/` (`admin/`, `components/`, `public/`).

## 📝 Scripts disponibles

### Racine
- `npm run dev` - Lance le backend et le frontend en parallèle
- `npm run install:all` - Installe les dépendances de la racine, du frontend et du backend (l'horloge s'installe à part)
- `npm run build:frontend` / `npm run start:backend` / `npm run start:frontend`

### Backend
- `npm run dev` - Serveur en mode développement (`node --watch`)
- `npm start` - Serveur en production
- `npm run migrate` - Crée une nouvelle migration (`prisma migrate dev`)
- `npm run migrate:prod` - Applique les migrations en production (`prisma migrate deploy`)
- `npm run generate` - Régénère le client Prisma
- `npm run studio` - Interface graphique de la base
- `npm run seed` / `npm run seed:safe` - Données d'exemple (destructif, base locale uniquement / non destructif)
- `npm run seed:demo` - Catalogue saisonnier francilien et fermes de démonstration, sans rien effacer
- `npm test` / `npm run test:watch` - Suite de tests Vitest (une fois / à chaque sauvegarde)

### Frontend
- `npm run dev` - Next.js en développement
- `npm run build` - Build de production
- `npm start` - Serveur de production
- `npm run lint` - ESLint
- `npm test` / `npm run test:watch` - Suite de tests Vitest (une fois / à chaque sauvegarde)
- `npm run photo:recette -- <photo> <n°> [--remplacer]` - Prépare la photo d'une recette (voir « Recettes & Cuisine »)

### Horloge
- `npm test` - Garde-fous de `wrangler.toml` et du Worker
- `npm run deploy` - Garde-fous, puis déploiement sur Cloudflare
- `npm run logs` - Passages en direct (`wrangler tail`)

## 🧪 Tests

Trois suites indépendantes, une par espace. Aucune ne demande quoi que ce soit à
démarrer : ni base de données, ni SMTP, ni réseau — tout ce qui dépasse du
module testé est remplacé par un double.

```bash
cd backend && npm test      # Vitest, 34 fichiers
cd frontend && npm test     # Vitest, 6 fichiers
cd horloge && npm test      # node --test, les garde-fous du déploiement
```

Côté **backend**, les tests sont rangés par type dans `backend/tests/` —
`unit/` (seul type peuplé à ce jour), `integration/` et `e2e/` (réservés),
`fixtures/` et `helpers/` pour les jeux de données et l'outillage partagés. Le
découpage dit ce qu'un fichier a le droit de toucher ; `backend/tests/README.md`
en donne la règle complète. Pour lancer un seul fichier :
`npm test -- tests/unit/email.mentions.test.js`.

Côté **frontend**, `frontend/tests/unit/` verrouille la porte d'invitation (y
compris le passage des vignettes de partage), les données structurées SEO, les
variables CSS réellement définies, le contraste des design tokens et la
recherche d'adhérent.

Côté **horloge**, la suite n'éprouve pas le Worker en marche : elle relit sa
configuration et refuse tout ce qui pourrait coûter ou s'emballer (voir
« L'horloge des jobs »). `npm run deploy` la passe d'abord et s'arrête si elle
échoue.

## 🐛 Débogage

**Le serveur refuse de démarrer :**
- Message « Variables d'environnement manquantes » : `DATABASE_URL`, `JWT_SECRET` ou `FRONTEND_URL` n'est pas défini
- Message « Identifiants SMTP manquants » en production : renseignez `BREVO_SMTP_USER` et `BREVO_SMTP_KEY` (voir `.env.example`, qui détaille où les récupérer dans Brevo)
- Message « Cookie d'authentification en SameSite=… sans protection CSRF » : le cookie a quitté `SameSite=Lax` sans jeton anti-CSRF (voir `CSRF_TOKEN_ENABLED`)

**Retrouver une action dans les logs Render :**
- `[Audit]` : chaque action du journal, réussie ou refusée, avec sa sévérité, l'identifiant de l'acteur et celui de la cible (le détail complet est dans **Administration → Journal**)
- `Erreur capturée` : chaque requête en échec, avec son statut HTTP, son chemin et l'identifiant de l'utilisateur connecté
- `[RateLimit]` : la première requête bloquée d'une adresse, avec le limiteur qui l'a arrêtée
- `[Planificateur]`, `[RetentionJob]`, `[Webhook Brevo]` : les tâches de fond et les retours du relais

**Problème de connexion à la DB :**
- Vérifiez que PostgreSQL est démarré
- Vérifiez la variable `DATABASE_URL` dans `.env`
- En production, erreur de certificat auto-signé juste après un changement de `DATABASE_URL` : un `sslmode=require` a été posé sur l'URL interne de Render (voir `DATABASE_URL` dans « Déploiement »)

**Erreurs CORS :**
- Vérifiez que `FRONTEND_URL` dans `backend/.env` correspond exactement à l'URL du frontend (schéma et sous-domaine compris)

**Session perdue à chaque rechargement :**
- Le cookie est `SameSite=Lax` : front et API doivent être sur le même site. Une URL de prévisualisation Vercel ne peut pas rester connectée.
- En local, vérifiez que `NEXT_PUBLIC_API_URL` pointe bien sur `http://localhost:4000/api` et non sur un domaine distant.

**Erreurs d'authentification :**
- Vérifiez que `JWT_SECRET` est défini dans `.env`
- Une déconnexion ou une réinitialisation de mot de passe incrémente `tokenVersion` et ferme volontairement les sessions ouvertes sur tous les appareils, pas seulement celle en cours

**Emails non reçus :**
- Vérifiez `BREVO_SMTP_USER`, `BREVO_SMTP_KEY` et `EMAIL_FROM`
- L'adresse `EMAIL_FROM` doit être validée comme expéditeur dans Brevo

## 📄 Licence

© Ludovic — tous droits réservés. Développé pour l'AMAP Aux P'tits Pois.

Le code est consultable sur ce dépôt public, mais aucune licence n'est concédée : il ne peut être ni copié, ni modifié, ni redistribué sans l'accord écrit de l'auteur.

## Crédits

- **Icônes légumes** : [OpenMoji](https://openmoji.org) — licence [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- **Icônes UI** : [Lucide React](https://lucide.dev)

---

Fait avec ❤️ pour promouvoir l'agriculture locale et les circuits courts

Ludovic
