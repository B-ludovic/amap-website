import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import emailService from '../services/email.service.js';
import {
  HttpBadRequestError,
  HttpConflictError,
  HttpUnauthorizedError,
  HttpForbiddenError,
  HttpNotFoundError,
  HttpTooManyRequestsError,
  httpStatusCodes,
} from '../utils/httpErrors.js';
import { normalizeFirstName, normalizeLastName, normalizeEmail, normalizeTitleCase } from '../utils/normalize.js';
import { CguAcceptanceSchema, EmailChangeSchema, PasswordSchema, ProfileSchema, RegisterSchema } from '../utils/validation.schemas.js';
import { CGU_VERSION } from '../config/cgu.js';
import { logAudit } from '../services/audit.service.js';
import { envoiPublicRetenu } from '../services/publicEmailGuard.service.js';
import {
  consignerCodeRefuse,
  consignerConnexionAdmin,
  consignerEchecDeConnexion,
  prevenirConnexionAdmin,
  tropDeCodesRefuses,
} from '../services/loginWatch.service.js';
import {
  chiffrer,
  dechiffrer,
  empreinteCodeSecours,
  genererCodesSecours,
  inscription,
  nouveauSecret,
  pasDuCode,
  verifierSecondFacteur,
} from '../services/totp.service.js';
import { confirmPassword } from '../services/reauth.service.js';
import { announceWithdrawal, releaseUpcomingShifts } from '../services/shiftRelease.service.js';
import { revokeProducerAccess } from '../services/producerAccess.service.js';
import { DELETED_ACCOUNT_RETENTION_DAYS } from '../jobs/dataRetention.job.js';
import { CONTACT_EMAIL } from '../config/association.js';
import { parisIsoDay, parisMidnight } from '../utils/parisDate.js';
import { safeMessage } from '../utils/safeMessage.js';
import { BCRYPT_COST } from '../config/bcrypt.js';

// Lancé sans être attendu ; un échec ne va qu'aux logs.
const sansAttendre = (travail, quoi) => {
    void Promise.resolve().then(travail).catch((error) => console.error(`[Auth] ${quoi} : ${safeMessage(error)}`));
};

const hachagesFactices = new Map();
const hachageFactice = (cout) => {
    if (!hachagesFactices.has(cout)) hachagesFactices.set(cout, bcrypt.hash(crypto.randomBytes(16).toString('hex'), cout));
    return hachagesFactices.get(cout);
};
// Dès le démarrage, du plus faible coût en base (10, avant le 15/08/2026) au coût en vigueur.
for (let cout = 10; cout <= BCRYPT_COST; cout++) hachageFactice(cout);

/* Même travail pour tout refus, sans quoi le temps de réponse dirait si l'adresse a
   un compte : sans compte actif, un hachage factice ; un hachage ancien, moins
   coûteux, se complète aux coûts suivants (2^c + 2^c + … + 2^(n-1) = 2^n). */
async function comparerMotDePasse(password, hachage) {
    if (!hachage) {
        await bcrypt.compare(password, await hachageFactice(BCRYPT_COST));
        return false;
    }

    const valide = await bcrypt.compare(password, hachage);
    for (let cout = bcrypt.getRounds(hachage); cout < BCRYPT_COST; cout++) {
        await bcrypt.compare(password, await hachageFactice(cout));
    }

    return valide;
}

// Seulement si le mot de passe n'a pas changé entre-temps.
const rehausserHachage = async (user, password) => {
    await prisma.user.updateMany({
        where: { id: user.id, password: user.password },
        data: { password: await bcrypt.hash(password, BCRYPT_COST) },
    });
};

// Token JWT
const generateToken = (userId, tokenVersion) => {
    return jwt.sign({ id: userId, tokenVersion }, process.env.JWT_SECRET, {
        expiresIn: '7d',
    });
};

/* Options du cookie d'auth

   SameSite se calcule sur le site (domaine enregistrable), pas sur l'origine :
   auxptitspois.fr et api.auxptitspois.fr sont same-site, donc Lax suffit pour
   tous les appels du front et ferme structurellement le CSRF — aucune requête
   venue d'un autre site n'emporte le cookie. Conséquence assumée : une
   prévisualisation sur *.vercel.app est cross-site et perd l'authentification.

   Ce « Lax » n'est pas un réglage parmi d'autres : c'est la seule protection
   anti-CSRF de l'application. Il n'existe aucun jeton dans le dépôt, et il n'en
   faut pas tant que cette valeur tient. Le jour où l'API déménage sur un domaine
   étranger au front — amap-api.onrender.com plutôt que api.auxptitspois.fr —,
   l'authentification cassera net, et le réflexe sera de passer à 'None' pour la
   réparer. Ce geste-là, seul, rouvre le CSRF en grand.

   D'où les deux garde-fous ci-dessous plutôt qu'un commentaire de plus : l'un
   refuse de démarrer si la valeur change sans jeton, l'autre prévient quand la
   configuration s'apprête à provoquer ce changement. */
const isProduction = process.env.NODE_ENV === 'production';

const SAME_SITE = 'Lax';

/* Premier garde-fou. Celui qui remplacera 'Lax' par 'None' pour débloquer une
   prévisualisation ou un déménagement d'API se heurtera au démarrage à ce
   message, plutôt que de découvrir six mois plus tard que l'application n'a plus
   aucune défense. Poser CSRF_TOKEN_ENABLED=true est la promesse explicite qu'un
   double-submit cookie a été mis en place — c'est-à-dire un jeton envoyé dans un
   cookie lisible et renvoyé par le front dans un en-tête, que seul un script du
   même site peut lire. */
if (SAME_SITE !== 'Lax' && process.env.CSRF_TOKEN_ENABLED !== 'true') {
    throw new Error(
        `Cookie d'authentification en SameSite=${SAME_SITE} sans protection CSRF. ` +
        'SameSite=Lax est la seule défense anti-CSRF de cette application : la quitter ' +
        'exige d\'introduire un jeton anti-CSRF (double-submit cookie) dans le même commit, ' +
        'puis de poser CSRF_TOKEN_ENABLED=true.'
    );
}

const cookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: SAME_SITE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
};

/* Entre le mot de passe accepté et le code : cinq minutes, signées d'une clé
   dérivée. Glissé à la place d'authToken, ce jeton échoue à la vérification. */
const COOKIE_ETAPE_TOTP = 'totpPending';
const cleEtapeTotp = () => crypto.createHash('sha256').update(`etape-totp:${process.env.JWT_SECRET}`).digest();
const ETAPE_EXPIREE = 'Étape expirée : saisissez de nouveau votre mot de passe.';

/* Domaine enregistrable, approché par ses deux derniers labels. Ce n'est pas la
   liste des suffixes publics — « bbc.co.uk » y serait lu « co.uk » —, mais aucun
   déploiement du projet n'utilise de suffixe à deux niveaux, et l'approximation
   suffit à distinguer auxptitspois.fr de onrender.com ou de vercel.app. */
const registrableDomain = (hostname) => hostname.split('.').slice(-2).join('.');

let crossSiteWarningSent = false;

/* Second garde-fou. Il ne protège de rien par lui-même : il nomme la panne à
   l'instant où elle se produit. Quand l'API pose un cookie Lax depuis un domaine
   étranger à celui du front, le navigateur acceptera le cookie mais ne le
   renverra jamais, et la connexion échouera sans message — la trace la plus
   coûteuse à diagnostiquer qui soit. Une ligne de log ici épargne une soirée, et
   surtout elle rappelle la solution correcte avant que le réflexe 'None' ne
   s'installe. */
const warnIfCrossSite = (req) => {
    if (crossSiteWarningSent || !process.env.FRONTEND_URL) return;

    try {
        const frontDomain = registrableDomain(new URL(process.env.FRONTEND_URL).hostname);
        const apiDomain = registrableDomain(req.hostname);

        if (frontDomain !== apiDomain) {
            crossSiteWarningSent = true;
            console.warn(
                `[Auth] Le cookie est posé depuis « ${req.hostname} » alors que le front est sur ` +
                `« ${frontDomain} » : ces deux domaines sont cross-site, le navigateur ne renverra ` +
                'donc pas un cookie SameSite=Lax et l\'authentification échouera. La réponse n\'est ' +
                'pas de passer à SameSite=None — cela rouvrirait le CSRF — mais de servir l\'API ' +
                'depuis un sous-domaine du front, ou d\'ajouter un jeton anti-CSRF.'
            );
        }
    } catch {
        // FRONTEND_URL malformée : ce diagnostic ne doit jamais empêcher une connexion.
    }
};

const cguAcceptees = async (userId) => Boolean(await prisma.cguAcceptance.findUnique({
    where: { userId_version: { userId, version: CGU_VERSION } },
    select: { id: true },
}));

async function prevenirAdresseDejaPrise(user) {
    if (await envoiPublicRetenu(user.email, 'ACCOUNT_ALREADY_EXISTS')) return;

    await emailService.sendAccountAlreadyExists(user);
}

async function creerCompte({ email, password, firstName, lastName, phone, cguVersion, newsletterOptIn }) {
    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);

    // Générer un token de vérification email
    const emailVerifyToken = crypto.randomBytes(32).toString('hex');
    const emailVerifyTokenHash = crypto.createHash('sha256').update(emailVerifyToken).digest('hex');
    const emailVerifyTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 heures

    const user = await prisma.user.create({
        data: {
            email,
            password: hashedPassword,
            firstName: normalizeFirstName(firstName),
            lastName: normalizeLastName(lastName),
            phone,
            newsletterOptIn,
            emailVerified: false,
            emailVerifyToken: emailVerifyTokenHash,
            emailVerifyTokenExpiry,
            cguAcceptances: { create: { version: cguVersion } },
        }
    });

    if (!(await envoiPublicRetenu(user.email, 'EMAIL_VERIFICATION'))) {
        await emailService.sendEmailVerification(user, emailVerifyToken);
    }

    // En développement, afficher l'URL de confirmation dans la console
    if (process.env.NODE_ENV !== 'production') {
        const verifyUrl = `${process.env.FRONTEND_URL}/auth/confirm-email/${emailVerifyToken}`;
        console.log(`\n🔗 [DEV] URL de confirmation email pour ${email}:\n   ${verifyUrl}\n`);
    }
}

// Inscription d'un nouvel utilisateur
const register = asyncHandler(async (req, res) => {
    const { password } = req.body;

    const registerCheck = RegisterSchema.safeParse(req.body);
    if (!registerCheck.success) throw new HttpBadRequestError(registerCheck.error.issues[0].message);

    const pwdCheck = PasswordSchema.safeParse(password);
    if (!pwdCheck.success) throw new HttpBadRequestError(pwdCheck.error.issues[0].message);

    // Réponse identique, et dans le même temps, que l'email soit libre ou déjà pris :
    // un 409 « existe déjà » ou une réponse plus lente permettrait à un tiers de
    // vérifier qui est adhérent, simplement en tentant une inscription à son adresse.
    const existingUser = await prisma.user.findUnique({ where: { email: registerCheck.data.email } });
    if (existingUser) {
        sansAttendre(() => prevenirAdresseDejaPrise(existingUser), 'avis d\'adresse déjà prise non envoyé');
    } else {
        sansAttendre(() => creerCompte({ ...registerCheck.data, password }), 'compte non créé');
    }

    res.status(httpStatusCodes.CREATED).json({
        success: true,
        message: 'Inscription réussie ! Consultez votre email pour confirmer votre adresse.',
    });
});

// Connexion d'un utilisateur
const login = asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    // Verifier que tous les champs sont fournis
    if (!email || !password || typeof password !== 'string') {
        throw new HttpBadRequestError('Email et mot de passe sont requis.');
    }

    // Un compte supprimé répond comme une adresse inconnue : jamais comparé à son
    // vrai mot de passe, sinon la réponse dirait si celui-ci était le bon.
    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    const compteActif = Boolean(user && !user.deletedAt);
    const isPasswordValid = await comparerMotDePasse(password, compteActif ? user.password : null);

    if (!compteActif) {
        await consignerEchecDeConnexion(req, null);
        throw new HttpUnauthorizedError('Email ou mot de passe incorrect.');
    }

    if (!isPasswordValid) {
        await consignerEchecDeConnexion(req, user);
        throw new HttpUnauthorizedError('Email ou mot de passe incorrect.');
    }

    if (bcrypt.getRounds(user.password) < BCRYPT_COST) {
        sansAttendre(() => rehausserHachage(user, password), 'hachage non rehaussé');
    }

    if (!user.emailVerified) {
        throw new HttpUnauthorizedError(
            'Veuillez confirmer votre adresse email avant de vous connecter.',
            'EMAIL_NOT_VERIFIED'
        );
    }

    if (user.totpEnabledAt) {
        if (user.role === 'ADMIN') prevenirConnexionAdmin(req, user, { codeDemande: true });
        warnIfCrossSite(req);
        const etape = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, cleEtapeTotp(), { expiresIn: '5m' });
        res.cookie(COOKIE_ETAPE_TOTP, etape, { ...cookieOptions, maxAge: 5 * 60 * 1000 });

        return res.json({ success: true, message: 'Code de vérification requis.', data: { totpRequired: true } });
    }

    if (user.role === 'ADMIN') {
        await consignerConnexionAdmin(req, user);
        prevenirConnexionAdmin(req, user);
    }

    await ouvrirSession(req, res, user);
});

const cibleCompte = (user) => ({ type: 'USER', id: user.id, label: user.email });

// Connexion, seconde étape : le code de l'application, ou un code de secours.
const loginTotp = asyncHandler(async (req, res) => {
    let etape;
    try {
        etape = jwt.verify(req.cookies?.[COOKIE_ETAPE_TOTP] ?? '', cleEtapeTotp());
    } catch {
        throw new HttpUnauthorizedError(ETAPE_EXPIREE, 'TOTP_STEP_EXPIRED');
    }

    const user = await prisma.user.findUnique({ where: { id: etape.id } });
    if (!user || user.deletedAt || !user.totpEnabledAt || user.tokenVersion !== etape.tokenVersion) {
        throw new HttpUnauthorizedError(ETAPE_EXPIREE, 'TOTP_STEP_EXPIRED');
    }

    if (await tropDeCodesRefuses(user.id)) {
        throw new HttpTooManyRequestsError('Trop de codes refusés, réessayez dans 15 minutes.');
    }

    const { code, recoveryCode } = req.body ?? {};
    if (!code && !recoveryCode) throw new HttpBadRequestError('Code requis.');

    const facteur = await verifierSecondFacteur(user, { code, recoveryCode });
    if (!facteur) {
        await consignerCodeRefuse(req, user, recoveryCode ? 'CODE_SECOURS_REFUSE' : 'CODE_REFUSE');
        throw new HttpUnauthorizedError('Code incorrect.');
    }

    res.clearCookie(COOKIE_ETAPE_TOTP, { ...cookieOptions, maxAge: undefined });
    if (facteur === 'secours') {
        await logAudit({ ip: req.ip, socket: req.socket, user }, 'TOTP_RECOVERY_CODE_USED', 'CRITICAL', cibleCompte(user));
    }
    if (user.role === 'ADMIN') await consignerConnexionAdmin(req, user);

    await ouvrirSession(req, res, user);
});

// Second facteur : un secret neuf, en attente tant qu'un premier code ne l'a pas confirmé.
const setupTotp = asyncHandler(async (req, res) => {
    await confirmPassword(req, req.body?.password, { cible: cibleCompte(req.user), refus: 'double authentification inchangée.' });

    const compte = await prisma.user.findUnique({ where: { id: req.user.id }, select: { totpEnabledAt: true } });
    if (compte.totpEnabledAt) throw new HttpConflictError('La double authentification est déjà active.');

    const secret = nouveauSecret();
    await prisma.user.update({ where: { id: req.user.id }, data: { totpSecret: chiffrer(secret), totpLastStep: null } });

    res.json({ success: true, data: await inscription(secret, req.user.email) });
});

const enableTotp = asyncHandler(async (req, res) => {
    const compte = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { totpSecret: true, totpEnabledAt: true },
    });
    if (compte.totpEnabledAt) throw new HttpConflictError('La double authentification est déjà active.');
    if (!compte.totpSecret) throw new HttpBadRequestError('Affichez d\'abord le QR code.');

    const pas = pasDuCode(dechiffrer(compte.totpSecret), req.body?.code);
    if (pas === null) throw new HttpBadRequestError('Code incorrect : vérifiez que l\'heure de votre téléphone est juste.');

    const codes = genererCodesSecours();
    const [user] = await prisma.$transaction([
        prisma.user.update({
            where: { id: req.user.id },
            data: { totpEnabledAt: new Date(), totpLastStep: pas, tokenVersion: { increment: 1 } },
            select: { id: true, email: true, firstName: true, tokenVersion: true },
        }),
        prisma.totpRecoveryCode.deleteMany({ where: { userId: req.user.id } }),
        prisma.totpRecoveryCode.createMany({ data: codes.map((c) => ({ userId: req.user.id, codeHash: empreinteCodeSecours(c) })) }),
    ]);

    // Les autres sessions tombent, celle-ci reçoit un jeton neuf.
    res.cookie('authToken', generateToken(user.id, user.tokenVersion), cookieOptions);
    await logAudit(req, 'TOTP_ENABLED', 'CRITICAL', cibleCompte(user));
    await emailService.sendTotpChanged(user, { actif: true });

    res.json({ success: true, message: 'Double authentification activée.', data: { recoveryCodes: codes } });
});

// Sans second facteur actif, retire seulement un secret resté en attente.
const disableTotp = asyncHandler(async (req, res) => {
    await confirmPassword(req, req.body?.password, { cible: cibleCompte(req.user), refus: 'double authentification toujours active.' });

    const compte = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { id: true, email: true, firstName: true, totpSecret: true, totpEnabledAt: true, totpLastStep: true },
    });

    if (compte.totpEnabledAt) {
        if (await tropDeCodesRefuses(compte.id)) {
            throw new HttpTooManyRequestsError('Trop de codes refusés, réessayez dans 15 minutes.');
        }

        if (!await verifierSecondFacteur(compte, req.body ?? {})) {
            await consignerCodeRefuse(req, compte, req.body?.recoveryCode ? 'CODE_SECOURS_REFUSE' : 'CODE_REFUSE');
            throw new HttpForbiddenError('Code incorrect : double authentification toujours active.');
        }
    }

    await prisma.$transaction([
        prisma.user.update({ where: { id: compte.id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } }),
        prisma.totpRecoveryCode.deleteMany({ where: { userId: compte.id } }),
    ]);

    if (compte.totpEnabledAt) {
        await logAudit(req, 'TOTP_DISABLED', 'CRITICAL', cibleCompte(compte));
        await emailService.sendTotpChanged(compte, { actif: false });
    }

    res.json({ success: true, message: 'Double authentification désactivée.' });
});

// Generer un token JWT (avec version pour révocation) et le poser en cookie HttpOnly
async function ouvrirSession(req, res, user) {
    const token = generateToken(user.id, user.tokenVersion);
    warnIfCrossSite(req);
    res.cookie('authToken', token, cookieOptions);

    res.json({
        success: true,
        message: 'Connexion réussie!',
        data: {
            user: {
                id: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                role: user.role,
                emailVerified: user.emailVerified,
                cguAccepted: await cguAcceptees(user.id),
            },
        }
    });
}

const MON_COMPTE = {
    id: true,
    email: true,
    firstName: true,
    lastName: true,
    phone: true,
    address: true,
    role: true,
    emailVerified: true,
    // L'espace adhérent affiche et bascule ce réglage depuis sa fiche
    newsletterOptIn: true,
    totpEnabledAt: true,
    createdAt: true,
    updatedAt: true,
};

// Récupérer les informations de l'utilisateur connecté
const getMe = asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: MON_COMPTE,
    });

    if (!user) {
        throw new HttpNotFoundError('Utilisateur non trouvé.');
    }

    res.json({
        success: true,
        data: {
            user: { ...user, cguAccepted: await cguAcceptees(user.id) },
        }
    });
});

// Un compte créé avant la case d'acceptation accepte les CGU à sa connexion suivante.
const acceptCgu = asyncHandler(async (req, res) => {
    const parsed = CguAcceptanceSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);

    // La première acceptation garde sa date.
    await prisma.cguAcceptance.upsert({
        where: { userId_version: { userId: req.user.id, version: CGU_VERSION } },
        create: { userId: req.user.id, version: CGU_VERSION },
        update: {},
    });

    res.json({ success: true, data: { cguAccepted: true } });
});

// Même forme d'adresse que la demande d'abonnement, que le contrat relit.
const updateMe = asyncHandler(async (req, res) => {
    const parsed = ProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
    const { firstName, lastName, phone, street, postalCode, city } = parsed.data;

    const user = await prisma.user.update({
        where: { id: req.user.id },
        data: {
            firstName: normalizeFirstName(firstName),
            lastName: normalizeLastName(lastName),
            phone,
            address: street ? normalizeTitleCase(`${street}, ${postalCode} ${city}`) : null,
        },
        select: MON_COMPTE,
    });

    res.json({
        success: true,
        message: 'Vos informations sont enregistrées.',
        data: { user: { ...user, cguAccepted: await cguAcceptees(user.id) } },
    });
});

const EMAIL_CHANGE_DEMANDE = 'Si cette adresse n\'est pas déjà celle d\'un autre compte, un lien de confirmation vient d\'y être envoyé. Votre compte garde l\'adresse actuelle jusqu\'au clic sur ce lien, valable 24 heures.';
const EMAIL_CHANGE_LIEN_INVALIDE = 'Lien invalide ou expiré : refaites la demande depuis votre espace adhérent.';

async function envoyerLienDeChangement(user, email) {
    const token = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({
        where: { id: user.id },
        data: {
            pendingEmail: email,
            pendingEmailToken: crypto.createHash('sha256').update(token).digest('hex'),
            pendingEmailTokenExpiry: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
    });
    await emailService.sendEmailChangeConfirmation(user, email, token);
}

/* Une adresse déjà prise reçoit la même réponse, dans le même temps, et aucun
   courriel : personne ne peut tester ici qu'une personne a un compte. */
const requestEmailChange = asyncHandler(async (req, res) => {
    const parsed = EmailChangeSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
    const { email } = parsed.data;

    if (email === req.user.email) {
        throw new HttpBadRequestError('C\'est déjà l\'adresse de votre compte.');
    }

    await confirmPassword(req, req.body?.password, {
        cible: { type: 'USER', id: req.user.id, label: req.user.email },
        details: { geste: 'CHANGE_EMAIL' },
        refus: 'votre adresse email n\'a pas été changée',
    });

    const prise = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!prise) sansAttendre(() => envoyerLienDeChangement(req.user, email), 'lien de changement d\'adresse non envoyé');

    res.json({ success: true, message: EMAIL_CHANGE_DEMANDE });
});

/* Le lien vaut preuve de la nouvelle boîte, le mot de passe a été vérifié à la
   demande : pas de session exigée. Les liens de réinitialisation partis vers
   l'ancienne adresse tombent avec elle. */
const confirmEmailChange = asyncHandler(async (req, res) => {
    const tokenHash = crypto.createHash('sha256').update(String(req.params.token)).digest('hex');

    const user = await prisma.user.findFirst({
        where: {
            pendingEmailToken: tokenHash,
            pendingEmailTokenExpiry: { gt: new Date() },
            deletedAt: null,
        },
        select: { id: true, email: true, firstName: true, pendingEmail: true },
    });
    if (!user?.pendingEmail) throw new HttpBadRequestError(EMAIL_CHANGE_LIEN_INVALIDE);

    const effacer = { pendingEmail: null, pendingEmailToken: null, pendingEmailTokenExpiry: null };
    try {
        await prisma.user.update({
            where: { id: user.id, pendingEmailToken: tokenHash },
            data: {
                ...effacer,
                email: user.pendingEmail,
                emailVerified: true,
                resetToken: null,
                resetTokenExpiry: null,
            },
        });
    } catch (erreur) {
        // P2025 : un second clic a déjà fait la bascule. P2002 : l'adresse a été
        // prise par un autre compte depuis la demande.
        if (erreur?.code === 'P2002') {
            await prisma.user.update({ where: { id: user.id }, data: effacer });
        }
        if (erreur?.code === 'P2002' || erreur?.code === 'P2025') {
            throw new HttpBadRequestError(EMAIL_CHANGE_LIEN_INVALIDE);
        }
        throw erreur;
    }

    await emailService.sendEmailChanged(user);

    res.json({
        success: true,
        message: 'Adresse email confirmée : la connexion et nos emails passent désormais par cette adresse.',
    });
});

// Confirmer l'email de l'utilisateur
const confirmEmail = asyncHandler(async (req, res) => {
    const { token } = req.params;

    // Hasher le token reçu pour le comparer avec celui en base
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const user = await prisma.user.findFirst({
        where: {
            emailVerifyToken: tokenHash,
            emailVerifyTokenExpiry: { gt: new Date() },
        },
    });

    if (!user) {
        throw new HttpBadRequestError('Lien de confirmation invalide ou expiré.');
    }

    await prisma.user.update({
        where: { id: user.id },
        data: {
            emailVerified: true,
            emailVerifyToken: null,
            emailVerifyTokenExpiry: null,
        },
    });

    res.json({
        success: true,
        message: 'Email confirmé avec succès !',
    });
});

const RENVOI_MUET = 'Si un compte non confirmé existe avec cet email, un nouveau lien a été envoyé.';

async function renvoyerLienDeConfirmation(user) {
    // Cooldown : 5 minutes entre chaque renvoi
    // emailVerifyTokenExpiry = createdAt + 24h
    // Le token a moins de 5 min si expiry > now + (24h - 5min)
    const COOLDOWN_MS = 5 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;
    if ((user.emailVerifyTokenExpiry && user.emailVerifyTokenExpiry.getTime() > Date.now() + (DAY_MS - COOLDOWN_MS))
        || await envoiPublicRetenu(user.email, 'EMAIL_VERIFICATION')) {
        return;
    }

    // Générer un nouveau token
    const emailVerifyToken = crypto.randomBytes(32).toString('hex');
    const emailVerifyTokenHash = crypto.createHash('sha256').update(emailVerifyToken).digest('hex');
    const emailVerifyTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await prisma.user.update({
        where: { id: user.id },
        data: {
            emailVerifyToken: emailVerifyTokenHash,
            emailVerifyTokenExpiry,
        },
    });

    await emailService.sendEmailVerification(user, emailVerifyToken);

    if (process.env.NODE_ENV !== 'production') {
        const verifyUrl = `${process.env.FRONTEND_URL}/auth/confirm-email/${emailVerifyToken}`;
        console.log(`\n🔗 [DEV] URL de confirmation email pour ${user.email}:\n   ${verifyUrl}\n`);
    }
}

// Renvoyer l'email de confirmation
const resendConfirmationEmail = asyncHandler(async (req, res) => {
    const { email } = req.body;

    if (!email) {
        throw new HttpBadRequestError('Email est requis.');
    }

    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } });

    // Ne pas révéler si l'utilisateur existe ou non, ni par la réponse ni par son délai
    if (user && !user.emailVerified) {
        sansAttendre(() => renvoyerLienDeConfirmation(user), 'lien de confirmation non renvoyé');
    }

    res.json({ success: true, message: RENVOI_MUET });
});

async function envoyerLienDeReinitialisation(user) {
    if (await envoiPublicRetenu(user.email, 'PASSWORD_RESET')) return;

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
    const resetTokenExpiry = new Date(Date.now() + 3600000); // 1 heure

    await prisma.user.update({
        where: { id: user.id },
        data: {
            resetToken: resetTokenHash,
            resetTokenExpiry: resetTokenExpiry,
        }
    });

    // Le jeton part en clair, seul son hachage est en base
    await emailService.sendPasswordResetEmail(user, resetToken);
}

// Mot de passe oublié
const forgotPassword = asyncHandler(async (req, res) => {
    const { email } = req.body;

    if (!email) {
        throw new HttpBadRequestError('Email est requis.');
    }

    const user = await prisma.user.findUnique({ where: { email: normalizeEmail(email) } });

    // Après la réponse : attendre l'écriture et l'envoi dirait que l'adresse a un compte.
    if (user) sansAttendre(() => envoyerLienDeReinitialisation(user), 'lien de réinitialisation non envoyé');

    res.json({
        success: true,
        message: 'Si un compte avec cet email existe, un email de réinitialisation a été envoyé.',
    });
});

// Réinitialisation du mot de passe
const resetPassword = asyncHandler(async (req, res) => {
    const { token, password } = req.body;

    // Contrôlé avant tout usage : crypto.update() lève un TypeError brut sur autre
    // chose qu'une chaîne, qui ressortirait en 500 au lieu du message attendu
    if (!token || typeof token !== 'string') {
        throw new HttpBadRequestError('Lien de réinitialisation invalide.');
    }

    if (!password) {
        throw new HttpBadRequestError('Nouveau mot de passe est requis.');
    }

    const pwdCheck = PasswordSchema.safeParse(password);
    if (!pwdCheck.success) throw new HttpBadRequestError(pwdCheck.error.issues[0].message);

    // Hasher le token reçu pour le comparer
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    // Trouver l'utilisateur avec ce token
    const user = await prisma.user.findFirst({
        where: {
            resetToken: tokenHash,
            resetTokenExpiry: {
                gt: new Date(), // Token non expiré
            },
        },
    });

    if (!user) {
        throw new HttpBadRequestError('Token invalide ou expiré.');
    }

    // Hasher le nouveau mot de passe
    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);

    // Mettre à jour le mot de passe, supprimer le token
    // et révoquer les sessions ouvertes (tokenVersion) : le nouveau mot de passe
    // ne protège rien tant qu'un ancien cookie reste valable
    await prisma.user.update({
        where: { id: user.id },
        data: {
            password: hashedPassword,
            resetToken: null,
            resetTokenExpiry: null,
            tokenVersion: { increment: 1 },
        },
    });

    /* Prévenir vaut détection : une prise de contrôle par la boîte email ne
       laisse aucune autre trace visible du côté de l'adhérent, qui se découvre
       seulement déconnecté. Un envoi refusé ne remet pas en cause le changement,
       déjà écrit — le service trace son échec sans lever. */
    await emailService.sendPasswordChanged(user);

    res.json({
        success: true,
        message: 'Mot de passe réinitialisé avec succès!',
    });
});

// Export des données personnelles (RGPD art. 20 — droit à la portabilité)
const exportMe = asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            address: true,
            role: true,
            emailVerified: true,
            /* L'export RGPD doit montrer l'opposition et sa date : c'est la
               preuve que l'association tient de son côté, l'adhérent a droit à
               la même copie. */
            newsletterOptIn: true,
            newsletterOptOutAt: true,
            cguAcceptances: {
                select: { version: true, acceptedAt: true },
                orderBy: { acceptedAt: 'asc' },
            },
            createdAt: true,
            subscriptionRequests: {
                select: {
                    // Copiées du profil à l'envoi : elles peuvent différer du profil actuel.
                    firstName: true,
                    lastName: true,
                    email: true,
                    phone: true,
                    type: true,
                    basketSize: true,
                    pricingType: true,
                    paymentType: true,
                    paymentMethod: true,
                    message: true,
                    status: true,
                    createdAt: true,
                }
            },
            extraContractRequests: {
                select: { contract: { select: { label: true } }, status: true, createdAt: true },
                orderBy: { createdAt: 'asc' },
            },
            extraContractOrders: {
                select: {
                    number: true,
                    status: true,
                    paymentCount: true,
                    paymentMethod: true,
                    notes: true,
                    totalCents: true,
                    createdAt: true,
                    processedAt: true,
                    season: { select: { label: true, contract: { select: { label: true } } } },
                    payments: {
                        select: {
                            amountCents: true,
                            status: true,
                            checkNumber: true,
                            receivedAt: true,
                            remittedAt: true,
                            date: { select: { date: true } },
                            dueDate: true,
                        },
                        orderBy: { date: { date: 'asc' } },
                    },
                    lines: {
                        select: {
                            quantity: true,
                            unitPriceCents: true,
                            product: { select: { family: true, label: true } },
                            date: { select: { date: true } },
                        },
                        orderBy: [{ date: { date: 'asc' } }, { product: { position: 'asc' } }],
                    },
                },
                orderBy: { createdAt: 'asc' },
            },
            subscriptions: {
                select: {
                    subscriptionNumber: true,
                    type: true,
                    basketSize: true,
                    pricingType: true,
                    status: true,
                    startDate: true,
                    endDate: true,
                    price: true,
                    paidAmount: true,
                    pickups: {
                        select: {
                            pickupDate: true,
                            wasPickedUp: true,
                            pickedUpAt: true,
                        }
                    },
                    pauses: {
                        select: {
                            startDate: true,
                            endDate: true,
                            reason: true,
                        }
                    },
                    /* L'argent que l'adhérent a remis le concerne au premier chef :
                       sans le détail des chèques, il ne peut pas vérifier ce que
                       l'association dit détenir, ni contester un montant pièce en
                       main. Le numéro de chèque est de sa main, il lui revient. */
                    payments: {
                        select: {
                            amount: true,
                            method: true,
                            status: true,
                            checkNumber: true,
                            receivedAt: true,
                            dueDate: true,
                            remittedAt: true,
                        }
                    },
                }
            },
            /* Les permanences tenues : une présence datée, avec un rôle et un
               statut d'absence éventuel. C'est bien une donnée sur la personne. */
            shiftVolunteers: {
                select: {
                    role: true,
                    status: true,
                    createdAt: true,
                    shift: {
                        select: {
                            distributionDate: true,
                            startTime: true,
                            endTime: true,
                        }
                    },
                }
            },
            /* Le contenu appartient à l'association (voir la purge RGPD, qui le
               détache au lieu de le détruire), mais la signature est nominative :
               on restitue donc de quoi identifier ce qu'il a écrit, pas le texte. */
            recipes: {
                select: { title: true, slug: true, createdAt: true }
            },
            newsletters: {
                select: { subject: true, createdAt: true, sentAt: true }
            },
            producer: {
                select: { name: true }
            },
            // adminNotes reste dehors : écrite par l'admin, elle ne relève pas de la portabilité.
            producerAccessRequests: {
                select: {
                    farmClaim: true,
                    status: true,
                    producerId: true,
                    createdAt: true,
                    processedAt: true,
                    revokedAt: true,
                },
                orderBy: { createdAt: 'asc' },
            },
        }
    });

    if (!user) {
        throw new HttpNotFoundError('Compte introuvable');
    }

    /* La demande garde l'id de sa ferme sans relation : le nom se lit à part, et
       reste null si la fiche n'existe plus. */
    const fermeIds = [...new Set(user.producerAccessRequests.map((d) => d.producerId).filter(Boolean))];
    const fermes = fermeIds.length
        ? await prisma.producer.findMany({ where: { id: { in: fermeIds } }, select: { id: true, name: true } })
        : [];
    const nomDeFerme = new Map(fermes.map((f) => [f.id, f.name]));
    const producerAccessRequests = user.producerAccessRequests.map(({ producerId, ...demande }) => ({
        ...demande,
        producer: nomDeFerme.has(producerId) ? { name: nomDeFerme.get(producerId) } : null,
    }));

    const extraContractOrders = user.extraContractOrders.map(({ lines, payments, ...commande }) => ({
        ...commande,
        // Échéance : la livraison du 1er règlement, la date propre du 2e (sans livraison, rangé après).
        payments: payments.map(({ date, dueDate, ...reglement }) => ({ date: date?.date ?? dueDate, ...reglement })),
        lines: lines.map(({ product, date, ...ligne }) => ({
            date: date.date,
            family: product.family,
            label: product.label,
            ...ligne,
        })),
    }));

    /* Les messages de contact ne portent aucune relation vers le compte : le
       formulaire est public, il n'enregistre qu'une adresse. Le rapprochement se
       fait donc sur l'e-mail, seule clé disponible. Elle n'est pas vérifiée à
       l'envoi, si bien qu'un message écrit par un tiers sous cette adresse
       apparaîtrait ici — ce serait alors le texte de ce tiers, jamais les
       données d'un autre adhérent. */
    const contactMessages = await prisma.contactMessage.findMany({
        where: { email: user.email },
        select: { subject: true, message: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="mes-donnees-auxptitspois.json"');
    res.json({
        exportDate: new Date().toISOString(),
        source: 'Aux P\'tits Pois — export RGPD art. 20',
        data: { ...user, extraContractOrders, producerAccessRequests, contactMessages },
    });
});

/* Contrat en cours : abonnement en attente, actif ou en pause, ou commande de
   contrat annexe acceptée dont une livraison reste à venir, aujourd'hui compris. */
async function hasRunningContract(userId, now = new Date()) {
    const debutDuJour = parisMidnight(parisIsoDay(now));
    const [abonnements, commandes] = await Promise.all([
        prisma.subscription.count({
            where: { userId, status: { in: ['PENDING', 'ACTIVE', 'PAUSED'] } },
        }),
        prisma.extraContractOrder.count({
            where: { userId, status: 'ACCEPTED', lines: { some: { date: { date: { gte: debutDuJour } } } } },
        }),
    ]);

    return abonnements + commandes > 0;
}

// Suppression du compte — soft delete + déconnexion immédiate (RGPD art. 17)
const deleteMe = asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });

    if (!user || user.deletedAt) {
        throw new HttpNotFoundError('Compte introuvable');
    }

    if (user.role === 'ADMIN') {
        const activeAdminCount = await prisma.user.count({
            where: { role: 'ADMIN', deletedAt: null },
        });

        if (activeAdminCount <= 1) {
            throw new HttpBadRequestError('Impossible de supprimer le dernier administrateur');
        }
    }

    if (await hasRunningContract(user.id)) {
        throw new HttpConflictError(
            `Votre compte porte un contrat en cours : sa suppression passe par l'équipe, qui règle la fin du contrat avec le producteur. Écrivez-nous à ${CONTACT_EMAIL}.`
        );
    }

    await confirmPassword(req, req.body?.password, {
        cible: { type: 'USER', id: user.id, label: user.email },
        details: { geste: 'DELETE_USER', initiatedByUser: true },
        refus: 'votre compte n\'a pas été supprimé',
    });

    const { placesLiberees, revocation } = await prisma.$transaction(async (tx) => {
        await tx.user.update({
            where: { id: req.user.id },
            data: { deletedAt: new Date(), tokenVersion: { increment: 1 } },
        });
        const revocation = await revokeProducerAccess(tx, user.id, user.id);
        return { placesLiberees: await releaseUpcomingShifts(tx, user.id), revocation };
    });

    await logAudit(req, 'DELETE_USER', 'CRITICAL', {
        type: 'USER',
        id: user.id,
        label: user.email
    }, { initiatedByUser: true, releasedShifts: placesLiberees.length });

    if (revocation) {
        await logAudit(req, 'REVOKE_PRODUCER_ACCESS', 'CRITICAL', { type: 'USER', id: user.id, label: user.email }, {
            cause: 'DELETE_USER', initiatedByUser: true, requestId: revocation.requestId, producerId: revocation.producerId,
        });
    }

    await Promise.all(placesLiberees.map((place) => announceWithdrawal(place, { accountDeleted: true })));

    /* Sans accusé, l'adhérent qui exerce son droit à l'effacement n'a aucun
       moyen de savoir si sa demande a abouti — et c'est ce doute-là qui finit en
       réclamation. La date d'effacement vient du job de purge, pas d'un second
       exemplaire du délai. */
    const effaceLe = new Date();
    effaceLe.setDate(effaceLe.getDate() + DELETED_ACCOUNT_RETENTION_DAYS);

    await emailService.sendAccountDeleted(user, { effaceLe, permanencesLiberees: placesLiberees.length });

    res.clearCookie('authToken', { ...cookieOptions, maxAge: undefined });
    res.json({ success: true, message: 'Votre compte a été supprimé.' });
});

// Déconnexion — incrémente tokenVersion pour révoquer immédiatement tous les tokens actifs
const logout = asyncHandler(async (req, res) => {
    if (req.user?.id) {
        await prisma.user.update({
            where: { id: req.user.id },
            data: { tokenVersion: { increment: 1 } },
        });
    }
    res.clearCookie('authToken', { ...cookieOptions, maxAge: undefined });
    res.json({ success: true, message: 'Déconnexion réussie.' });
});

export {
    register,
    login,
    logout,
    getMe,
    updateMe,
    requestEmailChange,
    confirmEmailChange,
    acceptCgu,
    exportMe,
    deleteMe,
    confirmEmail,
    resendConfirmationEmail,
    forgotPassword,
    resetPassword,
    loginTotp,
    setupTotp,
    enableTotp,
    disableTotp
};