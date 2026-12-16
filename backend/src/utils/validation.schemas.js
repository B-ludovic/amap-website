import { z } from 'zod';
import { PAYMENT_TYPES, PAYMENT_METHODS } from './subscriptionPricing.js';
import { normalizeEmail, normalizePhone, normalizeTitleCase, normalizeRecipeText, normalizeRecipeMeasure, countWords, ingredientKey } from './normalize.js';
import { MEAL_CATEGORY_FR, MEAL_AREA_FR } from './recipeLabels.js';
import { CGU_VERSION } from '../config/cgu.js';

/* Un champ numérique laissé vide dans un formulaire arrive en « » : sans ce
   filtre, la coercition le transformerait en 0 au lieu de le laisser vide. */
const emptyToUndefined = (schema) =>
  z.preprocess(
    (value) => (value === '' || value === null ? undefined : value),
    schema.optional()
  );

const isHttpUrl = (value) => URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol);

export const PasswordSchema = z.string()
  .min(12, 'Le mot de passe doit contenir au moins 12 caractères')
  .regex(/[A-Z]/, 'Doit contenir au moins une majuscule')
  .regex(/[a-z]/, 'Doit contenir au moins une minuscule')
  .regex(/[0-9]/, 'Doit contenir au moins un chiffre')
  .regex(/[\W_]/, 'Doit contenir au moins un caractère spécial');

// Une page restée ouverte pendant un changement de version envoie l'ancienne.
const cguEnVigueur = (manquante) => z
  .string({ error: manquante })
  .refine((version) => version === CGU_VERSION, 'Les conditions générales ont changé : rechargez la page pour lire la version en vigueur.');

export const CguAcceptanceSchema = z.object({
  version: cguEnVigueur('Acceptez les conditions générales d\'utilisation pour continuer.'),
});

// Au moins une lettre : « - », « ' » ou un accent seul ne font pas un nom.
const NOM_VALIDE = /^(?=.*\p{L})[\p{L}\p{M}\s'’-]+$/u;
const TELEPHONE_VALIDE = /^[0-9+\s.-]{6,20}$/;

export const RegisterSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email invalide').max(200, 'Email : 200 caractères maximum'),
  firstName: z.string().trim().min(1, 'Prénom requis').max(80, 'Prénom : 80 caractères maximum').regex(NOM_VALIDE, 'Prénom invalide'),
  lastName: z.string().trim().min(1, 'Nom requis').max(80, 'Nom : 80 caractères maximum').regex(NOM_VALIDE, 'Nom invalide'),
  phone: z.string().trim().regex(TELEPHONE_VALIDE, 'Téléphone invalide').transform(normalizePhone),
  cguVersion: cguEnVigueur('Acceptez les conditions générales d\'utilisation pour créer votre compte.'),
  newsletterOptIn: z.boolean().default(false),
});

const champAdresse = (max, libelle) =>
  z.string({ error: `${libelle} invalide` }).trim().max(max, `${libelle} : ${max} caractères maximum`).default('');

/* Mêmes règles qu'à l'inscription. L'adresse va par trois champs, tous remplis ou
   tous vides : vides, elle est effacée. */
export const ProfileSchema = z.object({
  firstName: z.string({ error: 'Prénom requis' }).trim().min(1, 'Prénom requis').max(80, 'Prénom : 80 caractères maximum').regex(NOM_VALIDE, 'Prénom invalide'),
  lastName: z.string({ error: 'Nom requis' }).trim().min(1, 'Nom requis').max(80, 'Nom : 80 caractères maximum').regex(NOM_VALIDE, 'Nom invalide'),
  phone: z.string({ error: 'Téléphone requis' }).trim().min(1, 'Téléphone requis').regex(TELEPHONE_VALIDE, 'Téléphone invalide').transform(normalizePhone),
  street: champAdresse(200, 'Adresse'),
  postalCode: champAdresse(10, 'Code postal'),
  city: champAdresse(100, 'Ville'),
}).superRefine(({ street, postalCode, city }, ctx) => {
  const remplis = [street, postalCode, city].filter(Boolean).length;
  if (remplis > 0 && remplis < 3) {
    ctx.addIssue({ code: 'custom', message: 'Adresse incomplète : remplissez la rue, le code postal et la ville, ou laissez les trois vides.' });
  } else if (remplis === 3 && !/^\d{5}$/.test(postalCode)) {
    ctx.addIssue({ code: 'custom', message: 'Code postal invalide (5 chiffres)' });
  }
});

export const EmailChangeSchema = z.object({
  email: z.string({ error: 'Email requis' }).trim().toLowerCase().email('Email invalide').max(200, 'Email : 200 caractères maximum'),
});

/* La fiche passe par les mêmes normaliseurs que la candidature : une ferme
   s'écrit pareil, qu'elle vienne d'une acceptation ou de l'admin. L'exploitant·e
   garde sa casse : dans un champ libre, rien ne dit où commence le nom de famille. */
const resserrer = (texte) => texte && texte.replace(/\s+/g, ' ');

export const ProducerSchema = z.object({
  name:        z.string().trim().min(1, 'Nom requis').max(200, 'Nom : 200 caractères maximum').transform(normalizeTitleCase),
  description: z.string().trim().min(1, 'Description requise').max(5000, 'Description : 5000 caractères maximum'),
  email:       z.string().trim().email('Email invalide').transform(normalizeEmail),
  phone:       z.string().max(20).transform(normalizePhone).optional(),
  specialty:   z.string().trim().max(200).optional(),
  image:       z.string().max(500).optional(),
  // Fiche de la ferme, affichée sur la page publique des producteurs.
  // Le formulaire admin envoie une chaîne vide pour un champ laissé de côté :
  // on la ramène à undefined avant de valider, sinon « » deviendrait 0.
  city:            z.string().trim().max(120).optional().or(z.literal('')).transform(normalizeTitleCase),
  postalCode:      z.string().trim().regex(/^\d{5}$/, 'Code postal : 5 chiffres').optional().or(z.literal('')),
  distanceKm:      emptyToUndefined(z.coerce.number().int().min(0).max(300, 'Distance : 300 km maximum')),
  certification:   z.enum(['NONE', 'ORGANIC', 'CONVERSION']).optional(),
  farmDetailLabel: z.string().trim().max(40, 'Libellé : 40 caractères maximum').optional().or(z.literal('')),
  farmDetail:      z.string().trim().max(200, 'Détail : 200 caractères maximum').optional().or(z.literal('')),
  partnerSince:    emptyToUndefined(z.coerce.number().int().min(1900, 'Année invalide').max(2200, 'Année invalide')),
  // Le lien part tel quel dans un href public : http(s) seulement.
  website:         z.string().trim().max(300, 'Lien : 300 caractères maximum')
                     .refine((v) => v === '' || isHttpUrl(v), 'Lien invalide : il doit commencer par https://')
                     .optional(),
  isMainPartner:   z.boolean().optional(),
  address:         z.string().trim().max(200, 'Adresse : 200 caractères maximum').optional().or(z.literal('')).transform(normalizeTitleCase),
  representative:  z.string().trim().max(120, 'Exploitant·e : 120 caractères maximum').optional().or(z.literal('')).transform(resserrer),
  // Saisi groupé ou non, enregistré sans espaces.
  siret:           z.string().transform((v) => v.replace(/\s/g, '')).pipe(z.string().regex(/^(\d{14})?$/, 'SIRET : 14 chiffres')).optional(),
});

export const UpdateProducerSchema = ProducerSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const CATEGORIES_PRODUIT = ['VEGETABLES', 'FRUITS', 'EGGS', 'GROCERY'];

export const ProductSchema = z.object({
  name:        z.string().trim().min(1, 'Nom requis').max(200),
  producerId:  z.string().min(1, 'Producteur requis'),
  category:    z.enum(CATEGORIES_PRODUIT, { error: 'Catégorie invalide' }).optional(),
  description: z.string().max(1000).optional(),
  isExample:   z.boolean().optional(),
  isActive:    z.boolean().optional(),
  seasons:     z.array(z.enum(['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'])).min(1, 'Sélectionnez au moins une saison'),
  basketSizes: z.array(z.enum(['SMALL', 'LARGE'])).min(1, 'Sélectionnez au moins un format de panier'),
});

export const UpdateProductSchema = ProductSchema.partial();

export const SubscriptionRequestSchema = z.object({
  type:        z.enum(['ANNUAL', 'DISCOVERY'], { message: 'Type d\'abonnement invalide' }),
  basketSize:  z.enum(['SMALL', 'LARGE'], { message: 'Taille de panier invalide' }),
  // Jamais de tarif solidaire en ligne : ses bénéficiaires sont adressés par le Secours Catholique.
  pricingType: z.literal('NORMAL', { message: 'Type de tarification invalide' }).optional(),
  paymentType: z.enum(PAYMENT_TYPES, { message: 'Modalité de paiement invalide' }),
  paymentMethod: z.enum(PAYMENT_METHODS, { message: 'Moyen de règlement invalide' }),
  message:     z.string().max(1000, 'Message : 1000 caractères maximum').optional(),
  // L'adresse postale n'est demandée qu'ici : elle sert au contrat, pas au compte.
  street:      z.string({ error: 'Adresse requise' }).trim().min(1, 'Adresse requise').max(200, 'Adresse : 200 caractères maximum'),
  postalCode:  z.string({ error: 'Code postal requis' }).trim().regex(/^\d{5}$/, 'Code postal invalide (5 chiffres)'),
  city:        z.string({ error: 'Ville requise' }).trim().min(1, 'Ville requise').max(100, 'Ville : 100 caractères maximum'),
});

export const BasketTypeSchema = z.object({
  name:        z.string().min(1, 'Nom requis').max(200),
  description: z.string().min(1, 'Description requise').max(2000),
  price:       z.coerce.number().positive('Le prix doit être supérieur à 0'),
  image:       z.string().max(500).optional(),
});

export const BlogPostSchema = z.object({
  title:       z.string().min(1, 'Titre requis').max(300),
  content:     z.string().min(1, 'Contenu requis'),
  slug:        z.string().max(300).optional(),
  excerpt:     z.string().max(500).optional(),
  image:       z.string().max(500).optional(),
  isPublished: z.boolean().optional(),
});

export const ContactSchema = z.object({
  name:    z.string().min(1, 'Nom requis').max(100, 'Nom : 100 caractères maximum'),
  email:   z.string().email('Email invalide'),
  subject: z.string().min(1, 'Sujet requis').max(200, 'Sujet : 200 caractères maximum'),
  message: z.string().min(1, 'Message requis').max(5000, 'Message : 5000 caractères maximum'),
});

const texteRequis = (max, requis, libelle) =>
  z.string({ error: requis }).trim().min(1, requis).max(max, `${libelle} : ${max} caractères maximum`);

const texteFacultatif = (max, libelle) =>
  emptyToUndefined(z.string({ error: `${libelle} invalide` }).trim().max(max, `${libelle} : ${max} caractères maximum`));

// Les caractères bornent la taille, les mots la longueur à lire ; les noms de personne n'ont pas de plafond en mots.
const enMots = (schema, mots, libelle) =>
  schema.refine((texte) => countWords(texte) <= mots, `${libelle} : ${mots} mots maximum`);

// Recopiés dans frontend/src/lib/producerInquiry.js : un test du frontend confronte les deux.
export const PRODUCER_INQUIRY_WORDS = {
  farmName: 10,
  address: 15,
  city: 6,
  products: 120,
  certifications: 40,
  message: 250,
  availability: 40,
};

const W = PRODUCER_INQUIRY_WORDS;

export const ProducerInquirySchema = z.object({
  firstName:      texteRequis(100, 'Prénom requis', 'Prénom'),
  lastName:       texteRequis(100, 'Nom requis', 'Nom'),
  email:          z.string({ error: 'Email requis' }).trim().email('Email invalide').max(200, 'Email : 200 caractères maximum'),
  phone:          texteRequis(30, 'Téléphone requis', 'Téléphone').regex(/^[0-9\s.+()-]+$/, 'Téléphone invalide').transform(normalizePhone),
  farmName:       enMots(texteRequis(200, 'Nom de l\'exploitation requis', 'Nom de l\'exploitation'), W.farmName, 'Nom de l\'exploitation'),
  address:        enMots(texteRequis(255, 'Adresse requise', 'Adresse'), W.address, 'Adresse'),
  city:           enMots(texteRequis(100, 'Ville requise', 'Ville'), W.city, 'Ville'),
  postalCode:     z.string({ error: 'Code postal requis' }).trim().regex(/^\d{5}$/, 'Code postal invalide (5 chiffres requis).'),
  distance:       emptyToUndefined(z.coerce.number({ error: 'Distance invalide' }).int('Distance invalide').min(0, 'Distance invalide').max(300, 'Distance : 300 km maximum')),
  products:       enMots(texteRequis(2000, 'Types de produits requis', 'Produits'), W.products, 'Produits'),
  isBio:          z.boolean({ error: 'Case « bio » invalide' }).default(false),
  certifications: enMots(texteFacultatif(500, 'Certifications'), W.certifications, 'Certifications'),
  message:        enMots(texteFacultatif(2000, 'Message'), W.message, 'Message'),
  availability:   enMots(texteFacultatif(500, 'Disponibilités'), W.availability, 'Disponibilités'),
}, { error: 'Formulaire invalide' });

/* Un champ que l'admin vide doit pouvoir l'effacer : null passe jusqu'au
   contrôleur, au lieu d'être ramené à undefined comme dans texteFacultatif. */
const texteEffacable = (max, libelle) =>
  z.string({ error: `${libelle} invalide` }).trim().max(max, `${libelle} : ${max} caractères maximum`).nullable().optional();

const dateDuCalendrier = (requis) => z.union(
  [z.iso.date(), z.iso.datetime({ offset: true })],
  { error: (issue) => (issue.input === undefined || issue.input === '' ? requis : 'Date invalide') }
);

const heure = (libelle) =>
  z.string({ error: `${libelle} invalide` }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${libelle} invalide (HH:MM)`);

const identifiant = (requis) =>
  z.string({ error: requis }).trim().min(1, requis).max(64, requis);

// L'équipe : les états qu'un admin pose à la main. Une proposition n'en fait pas partie.
export const VOLUNTEER_STATUSES = ['CONFIRMED', 'CANCELLED', 'ABSENT'];

const shiftFields = {
  startTime:        heure('Heure de début').optional(),
  endTime:          heure('Heure de fin').optional(),
  volunteersNeeded: z.number({ error: 'Nombre de bénévoles invalide' })
    .int('Nombre de bénévoles invalide').min(1, 'Entre 1 et 10 bénévoles').max(10, 'Entre 1 et 10 bénévoles').optional(),
  notes:            texteEffacable(2000, 'Notes'),
  volunteers:       z.array(z.object({
    userId: identifiant('Bénévole invalide'),
    role:   texteEffacable(100, 'Rôle'),
    status: z.enum(VOLUNTEER_STATUSES, { error: 'Statut de bénévole invalide' }).optional(),
  }), { error: 'Équipe invalide' }).max(50, 'Équipe : 50 bénévoles maximum').optional(),
};

export const ShiftSchema = z.object({
  distributionDate: dateDuCalendrier('Date de distribution requise'),
  ...shiftFields,
});

export const UpdateShiftSchema = z.object({
  distributionDate: dateDuCalendrier('Date de distribution requise').optional(),
  ...shiftFields,
});

export const WeeklyBasketSchema = z.object({
  distributionDate: dateDuCalendrier('Date de distribution requise'),
  notes:            texteEffacable(2000, 'Notes'),
});

export const UpdateWeeklyBasketSchema = WeeklyBasketSchema.partial();

export const NewsletterSchema = z.object({
  subject: texteRequis(200, 'Objet requis', 'Objet'),
  content: z.string({ error: 'Contenu requis' }).min(1, 'Contenu requis').max(100_000, 'Contenu : 100 000 caractères maximum'),
  type:    z.enum(['GENERAL', 'WEEKLY_BASKET', 'RECIPE', 'ALERT', 'PRODUCER_NEWS'], { error: 'Type de newsletter invalide' }).optional(),
  target:  z.enum(['ALL', 'ACTIVE_SUBSCRIBERS', 'SOLIDARITY', 'TEST'], { error: 'Destinataires invalides' }).optional(),
});

export const UpdateNewsletterSchema = NewsletterSchema.partial().extend({
  scheduledFor: z.string({ error: 'Date de programmation invalide' }).max(40, 'Date de programmation invalide').nullable().optional(),
});

export const ClosureSchema = z.object({
  startDate: dateDuCalendrier('Date de début requise'),
  endDate:   dateDuCalendrier('Date de fin requise'),
  reason:    texteEffacable(500, 'Motif'),
  notify:    z.boolean({ error: 'Choix d\'annonce invalide' }).optional(),
});

// Plafond contre la faute de frappe : 298 tapé pour 29,80.
const MAX_WEEKLY_PRICE = 100;

const prixDuPanier = (libelle) => z
  .number({ error: `${libelle} : montant requis` })
  .positive(`${libelle} : montant positif requis`)
  .max(MAX_WEEKLY_PRICE, `${libelle} : ${MAX_WEEKLY_PRICE} € maximum par semaine`)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, `${libelle} : au centime près`);

const prixDeLaGrille = {
  smallWeeklyPrice: prixDuPanier('Petit panier'),
  largeWeeklyPrice: prixDuPanier('Grand panier'),
};

const grandPlusCher = [
  (g) => g.largeWeeklyPrice > g.smallWeeklyPrice,
  { message: 'Le grand panier doit coûter plus cher que le petit', path: ['largeWeeklyPrice'] },
];

// L'aperçu se passe de date : il montre les formules pendant la saisie.
export const PricingGridPricesSchema = z.object(prixDeLaGrille).refine(...grandPlusCher);

export const PricingGridSchema = z.object({
  ...prixDeLaGrille,
  effectiveFrom: z.iso.date({ error: (issue) => (issue.input ? 'Date d\'effet invalide' : 'Date d\'effet requise') }),
}).refine(...grandPlusCher);

export const ProducerAbsenceSchema = z.object({
  producerId: identifiant('Ferme requise'),
  startDate:  dateDuCalendrier('Date de début requise'),
  endDate:    dateDuCalendrier('Date de fin requise'),
  reason:     texteEffacable(500, 'Motif'),
});

export const UpdateProducerAbsenceSchema = ProducerAbsenceSchema.omit({ producerId: true }).partial();

// ESPACE PRODUCTEUR — la clé hors de ces listes est refusée par le contrôleur.

export const OwnProductSchema = z.object({
  name:        texteRequis(200, 'Nom requis', 'Nom'),
  category:    z.enum(CATEGORIES_PRODUIT, { error: 'Catégorie invalide' }).nullable().optional(),
  description: texteEffacable(1000, 'Description'),
  isActive:    z.boolean({ error: 'Case « actif » invalide' }).optional(),
  seasons:     ProductSchema.shape.seasons,
  basketSizes: ProductSchema.shape.basketSizes,
});

export const UpdateOwnProductSchema = OwnProductSchema.partial();

export const OwnAbsenceSchema = ProducerAbsenceSchema.omit({ producerId: true });

// Rien d'autre que la prétention : nom, prénom et email se lisent sur le compte.
export const ProducerAccessRequestSchema = z.object({
  farmClaim: texteRequis(500, 'Indiquez la ferme que vous représentez', 'Ferme'),
});

export const ApproveProducerAccessSchema = z.object({
  producerId: identifiant('Choisissez la fiche de la ferme'),
  adminNotes: texteFacultatif(2000, 'Notes'),
});

export const RejectProducerAccessSchema = z.object({
  adminNotes: texteFacultatif(2000, 'Notes'),
});

const ExtraContractStatus = z.enum(['PENDING', 'IN_PROGRESS', 'APPROVED', 'REJECTED'], { message: 'Statut invalide' });

export const ExtraContractFiltersSchema = z.object({
  contract: z.string().trim().min(1).max(60).optional(),
  status: ExtraContractStatus.optional(),
});

export const ExtraContractStatusSchema = z.object({
  status: ExtraContractStatus,
  adminNotes: texteFacultatif(2000, 'Notes'),
});

// CONTRATS (ADMIN)

// `me` mènerait aux routes /me de l'adhérent, `saisons` aux pages de saison de l'équipe.
const ADRESSES_RESERVEES = ['me', 'saisons'];
const NOM_SANS_PAGE = 'Ajoutez une lettre ou un chiffre au nom : la page des adhérents en a besoin';

export const ExtraContractSchema = z.object({
  label:        texteRequis(80, 'Nom requis', 'Nom'),
  productLabel: texteRequis(80, 'Type de produits requis', 'Type de produits'),
  // L'écran le tire du nom : un refus que le nom peut causer renvoie au nom.
  slug: z.string({ error: NOM_SANS_PAGE }).trim().toLowerCase()
    .min(1, NOM_SANS_PAGE)
    .max(40, 'Page des adhérents : 40 caractères maximum')
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Page des adhérents : lettres sans accent, chiffres et tirets')
    .refine((adresse) => !ADRESSES_RESERVEES.includes(adresse), 'Ce nom donne une page réservée par le site : changez-le'),
  numberPrefix: z.string({ error: 'Préfixe requis' }).trim().toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Préfixe : 3 lettres sans accent'),
  producerId: identifiant('Ferme invalide').optional(),
  isVisible:  z.boolean({ error: 'Visibilité invalide' }).optional(),
});

// L'adresse ne change plus après la création.
export const UpdateExtraContractSchema = ExtraContractSchema.omit({ slug: true }).partial();

// SAISONS DES CONTRATS ŒUFS ET ÉPICERIE (ADMIN)

const videEnNull = (max, libelle) => texteEffacable(max, libelle).transform((v) => (v === '' ? null : v));

const entier = (requis, min, max, libelle) => z
  .number({ error: requis })
  .int(`${libelle} : nombre entier requis`)
  .min(min, `${libelle} : ${min} minimum`)
  .max(max, `${libelle} : ${max} maximum`);

export const ExtraContractSeasonSchema = z.object({
  contractId:      identifiant('Choisissez le contrat'),
  label:           texteRequis(120, 'Libellé requis', 'Libellé'),
  maxPaymentCount: entier('Nombre de règlements requis', 1, 2, 'Nombre de règlements'),
  chequePayee:     texteRequis(120, 'Bénéficiaire des règlements requis', 'Bénéficiaire des règlements'),
});

// Le contrat ne change plus après la création.
export const UpdateExtraContractSeasonSchema = ExtraContractSeasonSchema.omit({ contractId: true }).partial();

export const ExtraContractSeasonStatusSchema = z.object({
  status: z.enum(['OPEN', 'CLOSED'], { message: 'Statut invalide' }),
});

export const ExtraContractDateSchema = z.object({
  date: z.iso.date({ error: (issue) => (issue.input ? 'Date invalide' : 'Date requise') }),
});

export const ExtraContractProductSchema = z.object({
  family:         videEnNull(120, 'Famille'),
  label:          texteRequis(200, 'Libellé requis', 'Libellé'),
  description:    videEnNull(1000, 'Descriptif'),
  unitPriceCents: entier('Prix requis', 1, 100000, 'Prix en centimes'),
});

export const UpdateExtraContractProductSchema = ExtraContractProductSchema.partial();

// COMMANDE D'UN ADHÉRENT : le serveur relit prix et dates, le total attendu sert à voir s'ils ont bougé.

export const ExtraContractOrderSchema = z.object({
  seasonId:           identifiant('Saison requise'),
  paymentMethod:      z.enum(PAYMENT_METHODS, { message: 'Moyen de règlement invalide' }),
  paymentCount:       entier('Nombre de règlements requis', 1, 2, 'Nombre de règlements'),
  notes:              videEnNull(1000, 'Précisions'),
  expectedTotalCents: entier('Total requis', 0, 2147483647, 'Total'),
  lines: z.array(z.object({
    productId: identifiant('Produit requis'),
    dateId:    identifiant('Date requise'),
    quantity:  entier('Quantité requise', 1, 99, 'Quantité'),
  }), { error: 'Choisissez au moins un produit' })
    .min(1, 'Choisissez au moins un produit')
    .max(500, 'Commande : 500 lignes maximum'),
  signed: z.literal(true, { error: 'Cochez « J\'ai lu le contrat et je l\'accepte » pour valider votre contrat.' }),
});

// Aperçu du contrat rempli, avant la case : la même commande, sans la signature.
export const ExtraContractOrderPreviewSchema = ExtraContractOrderSchema.omit({ signed: true });

// Un statut absent ou inconnu tombe sur le refus propre au moyen, écrit par le contrôleur.
export const ExtraContractPaymentUpdateSchema = z.object({
  status: z.enum(['EXPECTED', 'RECEIVED', 'REMITTED', 'FAILED', 'RETURNED']).optional().catch(undefined),
  password: z.string().optional().catch(undefined),
});

// Un mot de passe absent tombe sur le refus de confirmPassword, journalisé.
export const ExtraContractOrderCancelSchema = z.object({
  password: z.string().optional().catch(undefined),
});

export const ExtraContractOrderReopenSchema = ExtraContractOrderCancelSchema;

export const ExtraContractProductOrderSchema = z.object({
  productIds: z.array(identifiant('Produit invalide'), { error: 'Liste des produits requise' })
    .min(1, 'Liste des produits requise').max(500, 'Liste des produits : 500 maximum'),
});

// Plafonds d'une recette saisie, que les recettes d'origine respectent toutes.
// Les mots se comptent après normalisation ; les caractères arrêtent un mot sans fin.
export const RECIPE_LIMITS = {
  title:       { words: 12, chars: 90 },
  step:        { words: 50, chars: 350 },
  ingredient:  { words: 5, chars: 50 },
  measure:     { words: 4, chars: 30 },
  steps:       { min: 3, max: 8 },
  ingredients: { min: 2, max: 20 },
  minutes:     { min: 1, max: 720 },
  servings:    { min: 1, max: 20 },
};

const horsLimites = (texte, { words, chars }, libelle, requis) => {
  if (!texte) return requis;
  if (texte.length > chars) return `${libelle} : ${chars} caractères maximum`;
  if (countWords(texte) > words) return `${libelle} : ${words} mots maximum`;
  return null;
};

const { steps: ETAPES, ingredients: INGREDIENTS } = RECIPE_LIMITS;

/* alignName rend l'orthographe établie d'un nom d'ingrédient (voir
   recipeService.ingredientAligner). Ordre : normaliser, aligner, compter, puis
   refuser les doublons ; deux espaces ne font ni un mot ni un nom de plus. */
export const buildRecipeSchema = (alignName = (name) => name) => {
  return z.object({
    title: z.string({ error: 'Titre requis' }).transform(normalizeRecipeText),
    readyInMinutes: entier('Durée requise', RECIPE_LIMITS.minutes.min, RECIPE_LIMITS.minutes.max, 'Durée (minutes)'),
    servings: entier('Nombre de parts requis', RECIPE_LIMITS.servings.min, RECIPE_LIMITS.servings.max, 'Parts'),
    category: z.enum(Object.keys(MEAL_CATEGORY_FR), { error: 'Catégorie inconnue' }),
    area: z.preprocess(
      (value) => (value === '' || value === undefined ? null : value),
      z.enum(Object.keys(MEAL_AREA_FR), { error: 'Origine inconnue' }).nullable()
    ),
    extendedIngredients: z.array(z.object({
      name: z.string({ error: 'Nom d\'ingrédient invalide' }).transform((name) => alignName(normalizeRecipeText(name))),
      measure: z.string({ error: 'Mesure invalide' }).transform(normalizeRecipeMeasure),
    }), { error: 'Liste des ingrédients requise' })
      .min(INGREDIENTS.min, `De ${INGREDIENTS.min} à ${INGREDIENTS.max} ingrédients`)
      .max(INGREDIENTS.max, `De ${INGREDIENTS.min} à ${INGREDIENTS.max} ingrédients`),
    steps: z.array(z.object({
      text: z.string({ error: 'Texte d\'étape invalide' }).transform(normalizeRecipeText),
      ingredients: z.array(z.string({ error: 'Ingrédient d\'étape invalide' }).transform(normalizeRecipeText))
        .max(INGREDIENTS.max, `Une étape cite ${INGREDIENTS.max} ingrédients au plus`)
        .default([]),
    }), { error: 'Liste des étapes requise' })
      .min(ETAPES.min, `De ${ETAPES.min} à ${ETAPES.max} étapes`)
      .max(ETAPES.max, `De ${ETAPES.min} à ${ETAPES.max} étapes`),
    hasPhoto: z.boolean({ error: 'Photo en ligne : oui ou non' }).default(false),
  }).superRefine((recette, ctx) => {
    const signaler = (path, message) => message && ctx.addIssue({ code: 'custom', path, message });

    signaler(['title'], horsLimites(recette.title, RECIPE_LIMITS.title, 'Titre', 'Titre requis'));

    const listes = new Set();
    recette.extendedIngredients.forEach(({ name, measure }, i) => {
      signaler(['extendedIngredients', i, 'name'], horsLimites(name, RECIPE_LIMITS.ingredient, `Ingrédient ${i + 1}`, `Ingrédient ${i + 1} : nom requis`));
      signaler(['extendedIngredients', i, 'measure'], horsLimites(measure, RECIPE_LIMITS.measure, `Mesure de l'ingrédient ${i + 1}`, `Ingrédient ${i + 1} : mesure requise`));
      if (name && listes.has(ingredientKey(name))) signaler(['extendedIngredients', i, 'name'], `« ${name} » figure deux fois dans les ingrédients`);
      listes.add(ingredientKey(name));
    });

    recette.steps.forEach(({ text, ingredients }, i) => {
      signaler(['steps', i, 'text'], horsLimites(text, RECIPE_LIMITS.step, `Étape ${i + 1}`, `Étape ${i + 1} : texte requis`));
      for (const cite of ingredients) {
        if (!listes.has(ingredientKey(cite))) signaler(['steps', i, 'ingredients'], `Étape ${i + 1} : « ${cite} » n'est pas dans la liste des ingrédients`);
      }
    });
  }).transform((recette) => {
    // Les ingrédients cités par une étape : une fois chacun, dans l'ordre de la liste.
    const noms = recette.extendedIngredients.map(({ name }) => name);
    return {
      ...recette,
      steps: recette.steps.map(({ text, ingredients }) => {
        const cites = new Set(ingredients.map(ingredientKey));
        return { text, ingredients: noms.filter((nom) => cites.has(ingredientKey(nom))) };
      }),
    };
  });
};
