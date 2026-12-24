import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import emailService from '../services/email.service.js';
import contractService from '../services/contract.service.js';
import {
  HttpNotFoundError,
  HttpBadRequestError,
  HttpConflictError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { createSubscriptionWithNumber } from '../services/subscriptionNumber.service.js';
import { SubscriptionRequestSchema } from '../utils/validation.schemas.js';
import { normalizeTitleCase } from '../utils/normalize.js';
import { computeSubscriptionPrice, pricingBySize, modaliteDuContrat } from '../utils/subscriptionPricing.js';
import { findGridInForce } from '../services/pricingGrid.service.js';
import { findUpcomingClosures } from '../services/closure.service.js';
import { subscriptionOffer } from '../utils/subscriptionCalendar.js';
import { parisLongDate } from '../utils/parisDate.js';
import { signalDAbandon } from '../utils/abandon.js';

/* Le prix n'est pas stocké sur la demande : il découle de la formule choisie,
   des paniers et de la grille fixés à l'envoi. On le calcule à la lecture pour
   que l'administration annonce le montant exact du contrat qui sera créé, sans
   recopier la grille côté navigateur. `prices` donne les deux tarifs, entre
   lesquels l'administration choisit à l'approbation. */
const withPrice = ({ pricingGrid, ...request }) => ({
  ...request,
  price: computeSubscriptionPrice(request, pricingGrid),
  prices: Object.fromEntries(PRICING_TYPES.map((pricingType) => (
    [pricingType, computeSubscriptionPrice({ ...request, pricingType }, pricingGrid)]
  )))
});

const SUBSCRIPTION_TYPES = ['ANNUAL', 'DISCOVERY'];
const PRICING_TYPES = ['NORMAL', 'SOLIDARITY'];

/* Le tarif solidaire ne se demande pas en ligne : un renouvellement arrive au
   tarif normal. `solidarityContract` dit à l'administration que le dernier
   contrat de l'adhérent, hors celui que la demande a créé et hors contrat
   résilié, était solidaire. */
async function withSolidarityContract(requests) {
  const userIds = [...new Set(requests.map((request) => request.userId).filter(Boolean))];
  const contracts = userIds.length === 0 ? [] : await prisma.subscription.findMany({
    where: { userId: { in: userIds }, status: { not: 'CANCELLED' } },
    orderBy: { startDate: 'desc' },
    select: { userId: true, requestId: true, pricingType: true, subscriptionNumber: true, endDate: true }
  });

  return requests.map((request) => {
    const last = contracts.find((contract) => contract.userId === request.userId && contract.requestId !== request.id);
    return {
      ...request,
      solidarityContract: last?.pricingType === 'SOLIDARITY'
        ? { subscriptionNumber: last.subscriptionNumber, endDate: last.endDate }
        : null
    };
  });
}

const offerAt = async (type, sentAt) => subscriptionOffer(type, sentAt, await findUpcomingClosures(sentAt));

const closedOfferMessage = (offer) => (offer.type === 'DISCOVERY'
  ? `L'abonnement Découverte se demande du 1er au 30 septembre. Prochaine ouverture : le ${parisLongDate(offer.opensAt)}.`
  : `Plus aucune distribution n'est prévue d'ici la fin de l'année. Les adhésions pour l'année prochaine ouvrent le ${parisLongDate(offer.opensAt)}.`);

// CALENDRIER DES ADHÉSIONS (PUBLIC) — formules ouvertes aujourd'hui, période et prix.
export const getCalendar = asyncHandler(async (_req, res) => {
  const now = new Date();
  const closures = await findUpcomingClosures(now);
  const offers = {};

  for (const type of SUBSCRIPTION_TYPES) {
    const offer = subscriptionOffer(type, now, closures);

    offers[type] = offer.open
      ? { ...offer, pricing: pricingBySize(type, await findGridInForce(offer.contractStart), offer.deliveredWeeks) }
      : offer;
  }

  res.json({ success: true, data: { offers } });
});

// SOUMETTRE UNE DEMANDE D'ABONNEMENT (UTILISATEUR CONNECTÉ)
export const submitRequest = asyncHandler(async (req, res) => {
  const {
    type,
    basketSize,
    pricingType,
    paymentType,
    paymentMethod,
    message,
    street,
    postalCode,
    city
  } = req.body;

  // L'utilisateur est connecté, on récupère ses infos depuis req.user
  const user = await prisma.user.findUnique({
    where: { id: req.user.id }
  });

  if (!user) {
    throw new HttpNotFoundError('Utilisateur non trouvé');
  }

  // Validation
  const parsed = SubscriptionRequestSchema.safeParse({ type, basketSize, pricingType, paymentType, paymentMethod, message, street, postalCode, city });
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const address = normalizeTitleCase(`${parsed.data.street}, ${parsed.data.postalCode} ${parsed.data.city}`);

  const offer = await offerAt(type, new Date());
  if (!offer.open) throw new HttpConflictError(closedOfferMessage(offer));
  const grid = await findGridInForce(offer.contractStart);

  // Vérifier qu'il n'a pas déjà une demande en attente
  const existingRequest = await prisma.subscriptionRequest.findFirst({
    where: {
      userId: user.id,
      status: {
        in: ['PENDING', 'IN_PROGRESS']
      }
    }
  });

  if (existingRequest) {
    throw new HttpConflictError('Vous avez déjà une demande en cours de traitement');
  }

  // L'adresse va sur le compte, où le contrat la lit ; la demande copie le reste de l'identité.
  const [, request] = await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { address }
    }),
    prisma.subscriptionRequest.create({
      data: {
        userId: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone || '',
        type,
        basketSize,
        pricingType: 'NORMAL',
        paymentType,
        paymentMethod: parsed.data.paymentMethod,
        contractStart: offer.contractStart,
        contractEnd: offer.contractEnd,
        deliveredWeeks: offer.deliveredWeeks,
        pricingGridId: grid.id,
        message,
        status: 'PENDING'
      }
    })
  ]);

  // L'accusé à l'adhérent, l'avis à l'équipe
  await Promise.all([
    emailService.sendSubscriptionRequestConfirmation(request),
    emailService.sendSubscriptionRequestNotice(request),
  ]);

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Votre demande d\'abonnement a été envoyée avec succès. Nous vous recontacterons rapidement.',
    data: request
  });
});

// RÉCUPÉRER TOUTES LES DEMANDES (ADMIN)
export const getAllRequests = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const parsedPage = Math.max(parseInt(page) || 1, 1);
  const parsedLimit = Math.min(parseInt(limit) || 20, 100);

  const skip = (parsedPage - 1) * parsedLimit;

  let where = {};

  if (status) {
    where.status = status;
  }

  const [requests, total] = await Promise.all([
    prisma.subscriptionRequest.findMany({
      where,
      skip,
      take: parsedLimit,
      orderBy: {
        createdAt: 'desc'
      },
      include: { pricingGrid: true }
    }),
    prisma.subscriptionRequest.count({ where })
  ]);

  res.json({
    success: true,
    data: {
      requests: await withSolidarityContract(requests.map(withPrice)),
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit)
      }
    }
  });
});

// RÉCUPÉRER UNE DEMANDE PAR ID (ADMIN)
export const getRequestById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const request = await prisma.subscriptionRequest.findUnique({
    where: { id },
    include: { pricingGrid: true }
  });

  if (!request) {
    throw new HttpNotFoundError('Demande d\'abonnement non trouvée');
  }

  const [withContract] = await withSolidarityContract([withPrice(request)]);

  res.json({
    success: true,
    data: withContract
  });
});

// METTRE À JOUR LE STATUT (ADMIN)
export const updateRequestStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, adminNotes } = req.body;

  if (!status) {
    throw new HttpBadRequestError('Le statut est requis');
  }

  if (!['PENDING', 'IN_PROGRESS', 'APPROVED', 'REJECTED', 'ARCHIVED'].includes(status)) {
    throw new HttpBadRequestError('Statut invalide');
  }

  const request = await prisma.subscriptionRequest.findUnique({
    where: { id }
  });

  if (!request) {
    throw new HttpNotFoundError('Demande d\'abonnement non trouvée');
  }

  /* Le tampon de traitement se pose une seule fois. Réécrire une note sur une
     demande déjà traitée ne doit pas repousser sa date ni changer la main qui
     l'a traitée ; seul un retour en arrière (retour à « en attente ») efface
     le tampon. */
  const isProcessed = status === 'APPROVED' || status === 'REJECTED';

  const updatedRequest = await prisma.subscriptionRequest.update({
    where: { id },
    data: {
      status,
      adminNotes: adminNotes ?? request.adminNotes,
      processedAt: isProcessed ? (request.processedAt ?? new Date()) : null,
      processedBy: isProcessed ? (request.processedBy ?? req.user.id) : null
    }
  });

  if (status === 'REJECTED') {
    await logAudit(req, 'REJECT_SUBSCRIPTION_REQUEST', 'IMPORTANT', { type: 'SUBSCRIPTION_REQUEST', id, label: request.email });
  }

  /* L'email ne part qu'au changement d'état : le bouton « Enregistrer les
     notes » repasse le statut courant, et sans cette garde chaque note écrite
     renverrait un refus au candidat. */
  if (request.status !== status) {
    if (status === 'IN_PROGRESS') {
      await emailService.sendSubscriptionRequestWaitlisted(request);
    } else if (status === 'REJECTED') {
      await emailService.sendSubscriptionRequestRejected(request);
    }
  }

  res.json({
    success: true,
    message: 'Statut mis à jour avec succès',
    data: updatedRequest
  });
});

// APPROUVER ET CRÉER L'ABONNEMENT (ADMIN)
export const approveAndCreateSubscription = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { adminNotes, pricingType: chosenPricing } = req.body;

  // Le tarif solidaire ne se demande pas en ligne : l'administration l'attribue ici.
  if (chosenPricing !== undefined && !PRICING_TYPES.includes(chosenPricing)) {
    throw new HttpBadRequestError('Type de tarification invalide');
  }

  // 1. Récupérer la demande
  const request = await prisma.subscriptionRequest.findUnique({
    where: { id },
    include: { pricingGrid: true }
  });

  if (!request) {
    throw new HttpNotFoundError('Demande d\'abonnement non trouvée');
  }

  if (request.status === 'APPROVED') {
    throw new HttpConflictError('Cette demande a déjà été approuvée');
  }

  // 2. Récupérer le compte vérifié auquel la demande est rattachée
  if (!request.userId) {
    throw new HttpBadRequestError('Cette demande n\'est pas rattachée à un compte utilisateur vérifié');
  }

  const user = await prisma.user.findUnique({
    where: { id: request.userId }
  });

  if (!user || user.deletedAt || !user.emailVerified) {
    throw new HttpBadRequestError('Le compte utilisateur associé à cette demande est invalide');
  }

  // 3. Une période finie ne se rattrape pas : l'adhérent renvoie une demande.
  if (request.contractEnd < new Date()) {
    throw new HttpConflictError(
      `La période de cette demande a pris fin le ${parisLongDate(request.contractEnd)} : l'adhérent doit envoyer une nouvelle demande.`
    );
  }

  // 4. Récupérer le point de retrait par défaut
  const pickupLocation = await prisma.pickupLocation.findFirst({
    where: { isActive: true }
  });

  if (!pickupLocation) {
    throw new HttpBadRequestError('Aucun point de retrait actif trouvé');
  }

  // 5. Créer l'abonnement — le numéro lui est attribué à l'insertion. Période,
  // paniers et grille sont ceux que la demande a fixés à son envoi ; le tarif,
  // celui que l'administration choisit, et la demande le prend aussi.
  const pricingType = chosenPricing ?? request.pricingType;
  const subscription = await createSubscriptionWithNumber({
    data: {
      userId: user.id,
      requestId: request.id,
      type: request.type,
      basketSize: request.basketSize,
      pricingType,
      status: 'PENDING', // En attente de paiement
      startDate: request.contractStart,
      endDate: request.contractEnd,
      deliveredWeeks: request.deliveredWeeks,
      paidAmount: 0,
      pickupLocationId: pickupLocation.id
    },
    grid: request.pricingGrid,
    // Dans la transaction de la création. Le verrou par adhérent fait attendre une
    // seconde approbation simultanée, qui voit alors le contrat de la première.
    guard: async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;

      // Un contrat vivant qui recouvre la période bloque ; celui de l'année qui
      // finit ne bloque pas le renouvellement de décembre.
      const overlapping = await tx.subscription.findFirst({
        where: {
          userId: user.id,
          status: { in: ['ACTIVE', 'PENDING', 'PAUSED'] },
          startDate: { lte: request.contractEnd },
          endDate: { gte: request.contractStart }
        }
      });

      if (overlapping) {
        throw new HttpConflictError(
          `Cet utilisateur a déjà un contrat sur cette période (n° ${overlapping.subscriptionNumber}, jusqu'au ${parisLongDate(overlapping.endDate)})`
        );
      }

      const { count } = await tx.subscriptionRequest.updateMany({
        where: { id, status: { not: 'APPROVED' } },
        data: {
          status: 'APPROVED',
          pricingType,
          adminNotes: adminNotes || '',
          processedAt: new Date(),
          processedBy: req.user.id
        }
      });

      if (count === 0) {
        throw new HttpConflictError('Cette demande a déjà été approuvée');
      }
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true
        }
      },
      pickupLocation: true
    }
  });

  // 6. Envoyer email de confirmation — la modalité vient de la demande, le
  // contrat ne la porte pas : c'est elle qui dit combien de chèques préparer.
  await emailService.sendSubscriptionConfirmation(subscription, user, {
    paymentType: request.paymentType,
    paymentMethod: request.paymentMethod
  });

  await logAudit(req, 'APPROVE_SUBSCRIPTION_REQUEST', 'IMPORTANT', { type: 'SUBSCRIPTION_REQUEST', id, label: user.email }, {
    subscriptionNumber: subscription.subscriptionNumber,
    pricingType,
    ...(pricingType !== request.pricingType && { requestedPricingType: request.pricingType })
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Abonnement créé avec succès',
    data: {
      subscription,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName
      }
    }
  });
});

// GÉNÉRER LE CONTRAT PDF (ADMIN)
export const generateContract = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // 1. Récupérer la demande
  const request = await prisma.subscriptionRequest.findUnique({
    where: { id }
  });

  if (!request) {
    throw new HttpNotFoundError('Demande introuvable');
  }

  if (request.status !== 'APPROVED') {
    throw new HttpBadRequestError('Le contrat ne peut être généré que pour les demandes approuvées');
  }

  // 2. Récupérer le contrat que son approbation a créé
  const subscription = await prisma.subscription.findUnique({
    where: { requestId: request.id },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true
        }
      },
      pickupLocation: true,
      pricingGrid: true,
      payments: { select: { method: true } }
    }
  });

  if (!subscription) {
    throw new HttpNotFoundError('Aucun abonnement trouvé pour cette demande');
  }

  // 3. Générer le PDF
  const { method, paymentType } = modaliteDuContrat(subscription.payments, request);
  const pdfBuffer = await contractService.generateContract(subscription, subscription.user, paymentType, method, { compte: req.user.id, signal: signalDAbandon(res) });

  // 4. Définir les headers pour le téléchargement
  // Nom fait du seul numéro : un nom de famille hors latin-1 ferait échouer l'en-tête.
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="contrat-${subscription.subscriptionNumber}.pdf"`);
  res.setHeader('Content-Length', pdfBuffer.length);
  res.setHeader('Cache-Control', 'no-cache');

  // 5. Envoyer le PDF en buffer brut
  res.end(pdfBuffer, 'binary');
});

