import { prisma } from '../config/database.js';
import bcrypt from 'bcryptjs';
import { asyncHandler } from '../middlewares/error.middleware.js';
import emailService from '../services/email.service.js';
import contractService from '../services/contract.service.js';
import { z } from 'zod';
import {
  HttpNotFoundError,
  HttpBadRequestError,
  HttpConflictError,
  HttpForbiddenError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { createSubscriptionWithNumber } from '../services/subscriptionNumber.service.js';
import { computeRemainingPickups } from '../utils/subscriptionSchedule.js';
import { toCsv, sendCsv } from '../utils/csv.js';
import { parisNumericDate, parisIsoDay } from '../utils/parisDate.js';
import { findGridInForce } from '../services/pricingGrid.service.js';
import {
  getPricingGrid,
  installmentsFor,
  splitPayment,
  computeDueDates,
  modaliteDuContrat,
  PAYMENT_TYPES
} from '../utils/subscriptionPricing.js';

const SubscriptionTypeSchema = z.enum(['ANNUAL', 'DISCOVERY']);
const BasketSizeSchema = z.enum(['SMALL', 'LARGE']);
const PricingTypeSchema = z.enum(['NORMAL', 'SOLIDARITY']);
const emptyToUndefined = (value) => (value === '' || value === null ? undefined : value);
const DateSchema = z.preprocess(emptyToUndefined, z.coerce.date());
const OptionalDateSchema = z.preprocess(emptyToUndefined, z.coerce.date().optional());

const CreateSubscriptionSchema = z.object({
  userId: z.string().min(1, 'Utilisateur requis'),
  type: SubscriptionTypeSchema,
  basketSize: BasketSizeSchema,
  pricingType: PricingTypeSchema.optional().default('NORMAL'),
  startDate: DateSchema,
  endDate: DateSchema,
  pickupLocationId: z.string().min(1, 'Point de retrait requis')
}).refine(({ startDate, endDate }) => endDate > startDate, {
  message: 'La date de fin doit être postérieure à la date de début',
  path: ['endDate']
});

/* Remise des chèques. Le nombre suffit : les montants se déduisent du prix et
   les échéances du calendrier de saison. Les numéros sont facultatifs — on ne
   saisit pas sept chiffres debout devant une file d'attente. */
const RecordChequesSchema = z.object({
  paymentType: z.enum(PAYMENT_TYPES, { message: 'Modalité de règlement invalide' }),
  receivedAt: OptionalDateSchema,
  checkNumbers: z.array(z.string().trim().max(20)).optional()
});

// Échéancier de virements : même modalité et même calendrier que les chèques.
const RecordTransfersSchema = z.object({
  paymentType: z.enum(PAYMENT_TYPES, { message: 'Modalité de règlement invalide' })
});

const PaymentStatusSchema = z.enum(['EXPECTED', 'RECEIVED', 'REMITTED', 'FAILED', 'RETURNED']);

const STATUSES_BY_METHOD = {
  CHEQUE: ['RECEIVED', 'REMITTED', 'FAILED', 'RETURNED'],
  TRANSFER: ['EXPECTED', 'RECEIVED', 'FAILED', 'RETURNED']
};

const UpdatePaymentSchema = z.object({
  status: PaymentStatusSchema.optional(),
  checkNumber: z.string().trim().max(20).nullable().optional(),
  dueDate: OptionalDateSchema,
  password: z.string().optional()
});

/* Ce qui couvre le contrat : le chèque est dans la pochette ou remis à la ferme,
   le virement est arrivé. Un virement attendu ne couvre encore rien ; un chèque
   rejeté ou rendu, un virement manquant ou annulé non plus. */
const HELD_STATUSES = ['RECEIVED', 'REMITTED'];

/* paidAmount est un reflet, jamais une saisie : il se relit depuis les chèques à
   chaque fois qu'un seul d'entre eux bouge, dans la même transaction. Deux
   écritures indépendantes du même argent finiraient par se contredire, et c'est
   le tableau de bord qui mentirait en premier. */
const recomputePaidAmount = async (tx, subscriptionId) => {
  const { _sum } = await tx.payment.aggregate({
    where: { subscriptionId, status: { in: HELD_STATUSES } },
    _sum: { amount: true }
  });

  const held = Number((_sum.amount ?? 0).toFixed(2));
  await tx.subscription.update({ where: { id: subscriptionId }, data: { paidAmount: held } });

  return held;
};

/* Un seul pas en avant ne demande rien : le chèque quitte la pochette pour la
   ferme, le virement attendu arrive.

   Tout le reste — revenir en arrière, constater un rejet ou un manque, rendre,
   annuler — retire de l'argent au contrat ou efface un fait déjà consigné. Ceux-là
   demandent le mot de passe. */
const FORWARD_STEP = {
  CHEQUE: { RECEIVED: 'REMITTED' },
  TRANSFER: { EXPECTED: 'RECEIVED' }
};

const requiresReauth = (method, from, to) => FORWARD_STEP[method][from] !== to;

/* La date suit le statut plutôt que de traîner derrière lui : un chèque ramené
   « en main » n'a plus été remis, un virement ramené « attendu » n'est pas
   arrivé, et un chèque rejeté l'a bien été remis. */
const stampsFor = (status, payment, now) => ({
  EXPECTED: { receivedAt: null },
  RECEIVED: payment.method === 'TRANSFER'
    ? { receivedAt: payment.receivedAt ?? now }
    : { remittedAt: null },
  REMITTED: { remittedAt: payment.remittedAt ?? now },
  FAILED: {},
  RETURNED: { remittedAt: null }
}[status]);

// GRILLE TARIFAIRE (PUBLIC)
// Le formulaire d'abonnement affichait sa propre copie des prix, qui a fini par
// diverger de celle du serveur. Il la lit désormais ici : une seule table décide
// à la fois de ce qu'on annonce et de ce qui est facturé. Grille du jour.
const getPricing = asyncHandler(async (_req, res) => {
  const grid = await findGridInForce(new Date());

  res.json({
    success: true,
    data: { pricing: getPricingGrid(grid) }
  });
});

// RÉCUPÉRER TOUTES LES DEMANDES D'ABONNEMENT (ADMIN)
const getSubscriptionRequests = asyncHandler(async (req, res) => {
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
      }
    }),
    prisma.subscriptionRequest.count({ where })
  ]);

  res.json({
    success: true,
    data: {
      requests,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit)
      }
    }
  });
});

// Filtres de la liste admin, repris tels quels par l'export CSV.
const subscriptionListFilter = ({ status, type, pricingType, search }) => {
  const where = {};

  if (status) {
    where.status = status;
  }

  if (type) {
    where.type = type;
  }

  if (pricingType) {
    where.pricingType = pricingType;
  }

  /* Recherche sur le numéro de contrat et sur l'identité de l'adhérent. Elle
     doit passer par la base : la liste est paginée, filtrer les seuls contrats
     déjà chargés ne verrait que la page en cours. */
  const trimmedSearch = typeof search === 'string' ? search.trim() : '';

  if (trimmedSearch) {
    where.OR = [
      { subscriptionNumber: { contains: trimmedSearch, mode: 'insensitive' } },
      { user: { firstName: { contains: trimmedSearch, mode: 'insensitive' } } },
      { user: { lastName: { contains: trimmedSearch, mode: 'insensitive' } } },
      { user: { email: { contains: trimmedSearch, mode: 'insensitive' } } }
    ];
  }

  return where;
};

// RÉCUPÉRER TOUS LES ABONNEMENTS (ADMIN)
const getAllSubscriptions = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20 } = req.query;
  const parsedPage = Math.max(parseInt(page) || 1, 1);
  const parsedLimit = Math.min(parseInt(limit) || 20, 100);

  const skip = (parsedPage - 1) * parsedLimit;

  const where = subscriptionListFilter(req.query);

  const [subscriptions, total] = await Promise.all([
    prisma.subscription.findMany({
      where,
      skip,
      take: parsedLimit,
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
        pickupLocation: {
          select: {
            id: true,
            name: true,
            address: true,
            city: true
          }
        },
        _count: {
          select: {
            pickups: true
          }
        },
        pauses: {
          select: { startDate: true, endDate: true },
          orderBy: { endDate: 'desc' }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    }),
    prisma.subscription.count({ where })
  ]);

  /* La reprise des pauses expirées se faisait ici, sur les seuls abonnements que
     la page venait de charger. Elle appartient au job quotidien
     (jobs/pauseResume.job.js), qui voit toute la base et journalise la
     transition : consulter une liste ne change pas l'état des contrats. */

  const subscriptionsWithRemaining = subscriptions.map(sub => ({
    ...sub,
    pickupsRemaining: computeRemainingPickups({
      deliveredWeeks: sub.deliveredWeeks,
      pickupsDone: sub._count.pickups
    })
  }));

  res.json({
    success: true,
    data: {
      subscriptions: subscriptionsWithRemaining,
      pagination: {
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.ceil(total / parsedLimit)
      }
    }
  });
});

// RÉCUPÉRER UN ABONNEMENT (ADMIN)
const getSubscriptionById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          /* Permanences tenues par l'adhérent : la fiche de contrat les
             affiche, or elles pendent à l'utilisateur et non au contrat.
             Tenue veut dire confirmée et passée, ni proposée ni à venir. */
          _count: {
            select: {
              shiftVolunteers: {
                where: { status: 'CONFIRMED', shift: { distributionDate: { lt: new Date() } } }
              }
            }
          }
        }
      },
      pickupLocation: true,
      pickups: {
        include: {
          weeklyBasket: {
            select: {
              weekNumber: true,
              year: true,
              distributionDate: true
            }
          }
        },
        orderBy: {
          pickupDate: 'desc'
        },
        take: 10
      },
      pauses: {
        orderBy: {
          startDate: 'desc'
        }
      },
      request: { select: { paymentType: true, paymentMethod: true } },
      /* Par échéance croissante : les chèques d'une même remise partagent leur
         date de création à la milliseconde près, un tri par createdAt les
         sortirait dans un ordre arbitraire. C'est l'ordre de dépôt qui compte,
         c'est celui dans lequel le trésorier les lit. */
      payments: {
        orderBy: {
          dueDate: 'asc'
        }
      }
    }
  });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  /* `pickups` est tronqué aux dix derniers pour l'affichage : le décompte des
     retraits effectués se lit sur la table, pas sur la longueur du tableau. */
  const pickupsDone = await prisma.weeklyPickup.count({
    where: { subscriptionId: id }
  });

  res.json({
    success: true,
    data: {
      ...subscription,
      pickupsDone,
      pickupsRemaining: computeRemainingPickups({
        deliveredWeeks: subscription.deliveredWeeks,
        pickupsDone
      }),
      // Chèques que la remise écrira : découpés depuis le prix du contrat, pas depuis une grille.
      installments: installmentsFor(subscription.price)
    }
  });
});

// CRÉER UN ABONNEMENT (ADMIN - après validation demande)
const createSubscription = asyncHandler(async (req, res) => {
  const parsed = CreateSubscriptionSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);

  const { userId, type, basketSize, pricingType, startDate, endDate, pickupLocationId } = parsed.data;

  // Vérifier que l'utilisateur existe
  const user = await prisma.user.findUnique({ where: { id: userId } });

  if (!user) {
    throw new HttpNotFoundError('Utilisateur introuvable');
  }

  // Vérifier que le point de retrait existe
  const pickupLocation = await prisma.pickupLocation.findUnique({
    where: { id: pickupLocationId }
  });

  if (!pickupLocation) {
    throw new HttpNotFoundError('Point de retrait introuvable');
  }

  // Le numéro d'abonnement est attribué par le service, au moment de l'insertion.
  const subscription = await createSubscriptionWithNumber({
    data: {
      userId,
      type,
      basketSize,
      pricingType: pricingType || 'NORMAL',
      status: 'ACTIVE',
      startDate,
      endDate,
      paidAmount: 0,
      pickupLocationId
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true
        }
      },
      pickupLocation: true
    }
  });

  // Envoyer email de confirmation à l'adhérent
  await emailService.sendSubscriptionConfirmation(subscription, user);

  await logAudit(req, 'CREATE_SUBSCRIPTION', 'IMPORTANT', {
    type: 'SUBSCRIPTION',
    id: subscription.id,
    label: subscription.subscriptionNumber
  }, {
    price: subscription.price,
    pricingType: subscription.pricingType,
    startDate: subscription.startDate,
    endDate: subscription.endDate
  });

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: 'Abonnement créé avec succès',
    data: subscription
  });
});

/* RÈGLEMENTS (ADMIN) — c'est leur enregistrement qui active l'abonnement.

   Il remplace l'ancien bouton « Activer », qui basculait le statut sans que
   rien n'atteste d'un règlement : on pouvait avoir un abonnement actif, des
   paniers livrés chaque semaine, et pas un centime en face. Ici l'activation
   n'est plus un geste séparé, c'est la conséquence d'un fait — le trésorier
   tient les chèques, ou l'échéancier des virements est posé.

   D'où le sens du statut PENDING, qui devient précis : contrat édité,
   règlement pas encore enregistré.

   Un seul geste pour tout le règlement. Les montants se déduisent du prix, les
   échéances du calendrier de saison, le même pour les deux moyens. Un chèque
   naît en main, avec la date de remise ; un virement naît attendu, sans date de
   réception, et ne couvre le contrat qu'une fois arrivé. */
const MESSAGES_ENREGISTREMENT = {
  CHEQUE: (n) => `${n} chèque${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''}`,
  TRANSFER: (n) => `Échéancier de ${n} virement${n > 1 ? 's' : ''} enregistré`
};

const enregistrerReglements = async (req, res, { method, paymentType, receivedAt = null, checkNumbers = [] }) => {
  const { id } = req.params;

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: {
      payments: { select: { id: true } },
      // Pour le message d'activation, quand le règlement fait basculer le contrat.
      user: { select: { id: true, email: true, firstName: true } },
      pickupLocation: true
    }
  });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  /* Deux enregistrements pour un même abonnement doubleraient l'engagement en
     base. La correction passe par la marche arrière, pas par une seconde saisie. */
  if (subscription.payments.length > 0) {
    throw new HttpConflictError('Le règlement de cet abonnement a déjà été enregistré');
  }

  if (subscription.status === 'CANCELLED' || subscription.status === 'EXPIRED') {
    throw new HttpBadRequestError('Cet abonnement est clos : aucun règlement ne peut y être rattaché');
  }

  const amounts = splitPayment(subscription.price, paymentType);
  const dueDates = computeDueDates(subscription.startDate, paymentType);

  /* La somme des échéances vaut le prix par construction — la dernière est
     calculée par soustraction. On le vérifie tout de même avant d'écrire : c'est
     le seul endroit du projet où de l'argent entre en base, et une garantie
     qu'on ne contrôle jamais finit par ne plus en être une. */
  const total = Number(amounts.reduce((somme, montant) => somme + montant, 0).toFixed(2));

  if (total !== subscription.price) {
    throw new HttpBadRequestError(
      `Ventilation incohérente : ${total} € réparti pour un contrat de ${subscription.price} €`
    );
  }

  const { payments, updated } = await prisma.$transaction(async (tx) => {
    const payments = [];

    for (const [index, amount] of amounts.entries()) {
      payments.push(await tx.payment.create({
        data: method === 'TRANSFER'
          ? { subscriptionId: id, method, amount, status: 'EXPECTED', receivedAt: null, dueDate: dueDates[index] }
          : {
            subscriptionId: id,
            method,
            amount,
            status: 'RECEIVED',
            receivedAt,
            dueDate: dueDates[index],
            checkNumber: checkNumbers[index]?.trim() || null
          }
      }));
    }

    /* paidAmount reflète ce que l'association détient, pas ce qu'elle a encaissé.
       Il se relit depuis les lignes, ici comme partout ailleurs.

       Le statut ne passe à ACTIVE que depuis PENDING : enregistrer le règlement
       d'un abonnement en pause ne doit pas le réveiller. */
    await recomputePaidAmount(tx, id);

    const updated = subscription.status === 'PENDING'
      ? await tx.subscription.update({ where: { id }, data: { status: 'ACTIVE' } })
      : await tx.subscription.findUnique({ where: { id } });

    return { payments, updated };
  });

  await logAudit(req, method === 'TRANSFER' ? 'RECORD_TRANSFER_SCHEDULE' : 'RECORD_CHEQUES_RECEIVED', 'CRITICAL', {
    type: 'SUBSCRIPTION',
    id,
    label: subscription.subscriptionNumber
  }, {
    paymentType,
    ...(method === 'CHEQUE' && { receivedAt, numbered: checkNumbers.filter(Boolean).length }),
    amounts,
    dueDates,
    before: { status: subscription.status, paidAmount: subscription.paidAmount },
    after: { status: updated.status, paidAmount: updated.paidAmount }
  });

  /* L'autre moitié du message d'enregistrement, qui annonçait l'activation « à
     réception de votre règlement » : sans celui-ci, l'adhérent ne sait jamais
     que c'est arrivé. `updated` sort de la transaction sans ses relations. */
  if (subscription.status === 'PENDING' && updated.status === 'ACTIVE') {
    await emailService.sendSubscriptionConfirmation(
      { ...updated, pickupLocation: subscription.pickupLocation },
      subscription.user,
      { transfers: method === 'TRANSFER' ? payments : [] }
    );
  }

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: MESSAGES_ENREGISTREMENT[method](payments.length),
    data: { subscription: updated, payments }
  });
};

const recordChequesReceived = asyncHandler(async (req, res) => {
  const parsed = RecordChequesSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);

  const { paymentType, receivedAt, checkNumbers = [] } = parsed.data;
  await enregistrerReglements(req, res, {
    method: 'CHEQUE',
    paymentType,
    receivedAt: receivedAt ?? new Date(),
    checkNumbers
  });
});

const recordTransferSchedule = asyncHandler(async (req, res) => {
  const parsed = RecordTransfersSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);

  await enregistrerReglements(req, res, { method: 'TRANSFER', paymentType: parsed.data.paymentType });
});

/* DÉPLACER UNE LIGNE DE RÈGLEMENT (ADMIN)

   Le chèque quitte la pochette du trésorier pour la ferme, le virement attendu
   arrive : ces pas se font sans cérémonie, parce qu'on les répète et qu'ils ne
   retirent rien à personne.

   La marche arrière, elle, demande le mot de passe. Non pour savoir qui agit —
   la session le dit déjà et le journal l'écrit — mais pour établir que la
   personne devant le clavier est bien celle de la session, et non quelqu'un qui
   a ramassé la tablette restée déverrouillée sur la table d'une permanence.
   Cette garantie ne vaut que si chaque bénévole a son propre compte : derrière
   un compte partagé, le mot de passe ne prouve rien sur l'identité.

   Les échecs sont journalisés autant que les réussites. Une invite de mot de
   passe est un oracle, et un oracle que personne ne compte devient un moyen
   d'essayer le mot de passe de l'administrateur sans que rien ne le signale. */
const updatePayment = asyncHandler(async (req, res) => {
  const { id, paymentId } = req.params;

  const parsed = UpdatePaymentSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);

  const { status, checkNumber, dueDate, password } = parsed.data;

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { subscription: { select: { id: true, subscriptionNumber: true } } }
  });

  if (!payment || payment.subscriptionId !== id) {
    throw new HttpNotFoundError('Règlement introuvable pour ce contrat');
  }

  if (status !== undefined && !STATUSES_BY_METHOD[payment.method].includes(status)) {
    throw new HttpBadRequestError(payment.method === 'TRANSFER'
      ? 'Un virement est attendu, reçu, manquant ou annulé'
      : 'Un chèque est en main, remis à la ferme, rejeté ou rendu');
  }

  if (payment.method === 'TRANSFER' && checkNumber) {
    throw new HttpBadRequestError('Un virement n\'a pas de numéro de chèque');
  }

  const cible = { type: 'SUBSCRIPTION', id, label: payment.subscription.subscriptionNumber };
  const changeDeStatut = status !== undefined && status !== payment.status;
  const marcheArriere = changeDeStatut && requiresReauth(payment.method, payment.status, status);

  if (marcheArriere) {
    /* req.user est un extrait choisi par le middleware, sans l'empreinte du mot
       de passe : on la relit ici, et seulement pour cette comparaison. */
    const compte = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { password: true }
    });

    const valide = typeof password === 'string'
      && password.length > 0
      && compte
      && await bcrypt.compare(password, compte.password);

    if (!valide) {
      await logAudit(req, 'FAILED_PAYMENT_REAUTH', 'CRITICAL', cible, {
        paymentId,
        from: payment.status,
        to: status,
        motif: password ? 'mot de passe incorrect' : 'mot de passe absent'
      });

      /* 403 et non 401, bien qu'il s'agisse d'un mot de passe. La session est
         valide — c'est le contrôle d'élévation qui échoue. Le client traite tout
         401 sur route authentifiée comme une session expirée et renvoie à la
         page de connexion : une faute de frappe déconnecterait le trésorier en
         pleine permanence, la file d'attente devant lui. */
      throw new HttpForbiddenError(
        'Mot de passe incorrect : cette correction n\'a pas été enregistrée'
      );
    }
  }

  const now = new Date();

  const { updated, held } = await prisma.$transaction(async (tx) => {
    const updated = await tx.payment.update({
      where: { id: paymentId },
      data: {
        ...(changeDeStatut && { status, ...stampsFor(status, payment, now) }),
        ...(checkNumber !== undefined && { checkNumber: checkNumber || null }),
        ...(dueDate !== undefined && { dueDate })
      }
    });

    const held = await recomputePaidAmount(tx, id);

    return { updated, held };
  });

  await logAudit(req, 'UPDATE_PAYMENT_STATUS', marcheArriere ? 'CRITICAL' : 'IMPORTANT', cible, {
    paymentId,
    method: payment.method,
    montant: payment.amount,
    marcheArriere,
    before: { status: payment.status, dueDate: payment.dueDate, checkNumber: payment.checkNumber },
    after: { status: updated.status, dueDate: updated.dueDate, checkNumber: updated.checkNumber },
    paidAmount: held
  });

  res.json({
    success: true,
    message: marcheArriere ? 'Correction enregistrée' : 'Règlement mis à jour',
    data: { payment: updated, paidAmount: held }
  });
});

/* REMISE À LA FERME (ADMIN) — tous les chèques en main d'un contrat d'un coup,
   comme ils quittent la pochette : une transaction, une ligne au journal. */
const remitCheques = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    select: { id: true, subscriptionNumber: true }
  });
  if (!subscription) throw new HttpNotFoundError('Abonnement introuvable');

  const now = new Date();

  const { remis, held } = await prisma.$transaction(async (tx) => {
    const enMain = await tx.payment.findMany({
      where: { subscriptionId: id, method: 'CHEQUE', status: 'RECEIVED' },
      select: { id: true, amount: true }
    });
    if (enMain.length === 0) throw new HttpConflictError('Aucun chèque en main pour ce contrat');

    await tx.payment.updateMany({
      where: { id: { in: enMain.map((payment) => payment.id) }, method: 'CHEQUE', status: 'RECEIVED' },
      data: { status: 'REMITTED', remittedAt: now }
    });

    return { remis: enMain, held: await recomputePaidAmount(tx, id) };
  });

  await logAudit(req, 'UPDATE_PAYMENT_STATUS', 'IMPORTANT', {
    type: 'SUBSCRIPTION', id, label: subscription.subscriptionNumber
  }, {
    geste: 'REMIT_TO_FARM',
    paymentIds: remis.map((payment) => payment.id),
    montant: Number(remis.reduce((total, payment) => total + payment.amount, 0).toFixed(2)),
    paidAmount: held
  });

  res.json({
    success: true,
    message: `${remis.length} ${remis.length > 1 ? 'chèques remis' : 'chèque remis'} à la ferme`,
    data: { count: remis.length, paidAmount: held }
  });
});

/* VUE TRÉSORERIE (ADMIN)

   La fiche d'abonnement montre les règlements d'un adhérent ; cette vue-ci montre
   tous les chèques et virements de l'association, par mois d'encaissement. Le regroupement
   par mois est fait côté navigateur : c'est de la présentation, la base n'a pas
   à la connaître.

   Pas de pagination. Une AMAP compte quelques dizaines d'adhérents et un à
   quatre chèques chacun ; le tout tient dans une réponse, et le trésorier a
   besoin de la vue d'ensemble, pas d'une page sur trois. */
const getTreasuryCheques = asyncHandler(async (req, res) => {
  const payments = await prisma.payment.findMany({
    include: {
      subscription: {
        select: {
          id: true,
          subscriptionNumber: true,
          status: true,
          user: { select: { firstName: true, lastName: true, email: true } }
        }
      }
    },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }]
  });

  /* Le total est calculé sur les lignes qu'on renvoie, et non par un groupBy
     séparé : deux requêtes, ce sont deux instants, et l'écran finirait par
     afficher un chiffre que sa propre liste contredit. */
  const summary = { CHEQUE: {}, TRANSFER: {} };
  const compter = (method, status, montant) => {
    const seau = summary[method][status] ?? (summary[method][status] = { count: 0, amount: 0 });
    seau.count += 1;
    seau.amount = Number((seau.amount + montant).toFixed(2));
  };

  const cheques = payments.map((payment) => {
    compter(payment.method, payment.status, payment.amount);

    return {
      id: payment.id,
      subscriptionId: payment.subscriptionId,
      subscriptionNumber: payment.subscription.subscriptionNumber,
      subscriptionStatus: payment.subscription.status,
      member: `${payment.subscription.user.firstName} ${payment.subscription.user.lastName}`,
      email: payment.subscription.user.email,
      amount: payment.amount,
      method: payment.method,
      status: payment.status,
      dueDate: payment.dueDate,
      receivedAt: payment.receivedAt,
      remittedAt: payment.remittedAt,
      checkNumber: payment.checkNumber
    };
  });

  res.json({ success: true, data: { cheques, summary } });
});

// ANNULER UN ABONNEMENT (ADMIN)
const cancelSubscription = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  const subscription = await prisma.subscription.findUnique({ where: { id } });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  if (subscription.status === 'CANCELLED') {
    throw new HttpConflictError('Cet abonnement est déjà annulé');
  }

  const cancelled = await prisma.subscription.update({
    where: { id },
    data: {
      status: 'CANCELLED'
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true
        }
      }
    }
  });

  await emailService.sendSubscriptionCancellation(cancelled, cancelled.user);

  await logAudit(req, 'CANCEL_SUBSCRIPTION', 'IMPORTANT', { type: 'SUBSCRIPTION', id, label: subscription.subscriptionNumber });

  res.json({
    success: true,
    message: 'Abonnement annulé avec succès',
    data: cancelled
  });
});

// METTRE EN PAUSE UN ABONNEMENT (ADMIN)
const pauseSubscription = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { startDate, endDate, reason } = req.body;

  if (!startDate || !endDate) {
    throw new HttpBadRequestError('Dates de début et fin de pause requises');
  }

  const pauseStartDate = new Date(startDate);
  const pauseEndDate = new Date(endDate);

  if (Number.isNaN(pauseStartDate.getTime()) || Number.isNaN(pauseEndDate.getTime())) {
    throw new HttpBadRequestError('Dates de pause invalides');
  }

  if (pauseEndDate <= pauseStartDate) {
    throw new HttpBadRequestError('La date de fin de pause doit être postérieure à la date de début');
  }

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: { user: { select: { id: true, email: true, firstName: true } } }
  });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  if (subscription.status !== 'ACTIVE') {
    throw new HttpBadRequestError('Seuls les abonnements actifs peuvent être mis en pause');
  }

  // Vérifier la limite de 2 semaines (14 jours) au total
  const existingPauses = await prisma.subscriptionPause.findMany({ where: { subscriptionId: id } });
  const daysUsed = existingPauses.reduce((sum, p) =>
    sum + Math.round((new Date(p.endDate) - new Date(p.startDate)) / 86400000), 0
  );
  const daysRequested = Math.round((pauseEndDate - pauseStartDate) / 86400000);
  if (daysUsed + daysRequested > 14) {
    throw new HttpBadRequestError(
      `Limite de 2 semaines de pause atteinte. Jours déjà utilisés : ${daysUsed}/14`
    );
  }

  // Créer la pause
  const pause = await prisma.subscriptionPause.create({
    data: {
      subscriptionId: id,
      startDate: pauseStartDate,
      endDate: pauseEndDate,
      reason
    }
  });

  /* Le statut ne bascule que si la pause court déjà. Une pause annoncée pour le
     mois prochain coupait les paniers dès la saisie : l'adhérent qui prévenait
     tôt de ses vacances les perdait d'avance. Celles-là, le balayage horaire les
     endort le jour venu. */
  const dejaCommencee = pauseStartDate <= new Date();

  if (dejaCommencee) {
    await prisma.subscription.update({
      where: { id },
      data: { status: 'PAUSED' }
    });
  }

  /* Une pause suspend des livraisons dues et consomme un quota de quatorze jours
     par saison : c'est une modification du contrat, au même titre que
     l'activation et la résiliation qui, elles, étaient déjà journalisées. */
  await logAudit(req, 'PAUSE_SUBSCRIPTION', 'IMPORTANT', { type: 'SUBSCRIPTION', id, label: subscription.subscriptionNumber }, { startDate: pauseStartDate, endDate: pauseEndDate, reason: reason ?? null, daysUsedBefore: daysUsed, daysRequested, applied: dejaCommencee });

  await emailService.sendSubscriptionPaused(subscription, subscription.user, {
    startDate: pauseStartDate,
    endDate: pauseEndDate,
    joursRestants: 14 - daysUsed - daysRequested
  });

  res.json({
    success: true,
    message: dejaCommencee
      ? 'Abonnement mis en pause avec succès'
      : `Pause enregistrée : elle prendra effet le ${pauseStartDate.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}`,
    data: pause
  });
});

// REPRENDRE UN ABONNEMENT (ADMIN)
const resumeSubscription = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, email: true, firstName: true } },
      pickupLocation: true
    }
  });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  if (subscription.status !== 'PAUSED') {
    throw new HttpBadRequestError('Seuls les abonnements en pause peuvent être repris');
  }

  const resumed = await prisma.subscription.update({
    where: { id },
    data: { status: 'ACTIVE' }
  });

  /* Reprise à la main, par opposition à celle du job quotidien, qui journalise de
     son côté sous UPDATE_SUBSCRIPTION_STATUS avec « système » pour auteur. Les
     deux se distinguent ainsi dans le journal : une reprise anticipée n'est pas
     une fin de pause. */
  await logAudit(req, 'RESUME_SUBSCRIPTION', 'IMPORTANT', { type: 'SUBSCRIPTION', id, label: subscription.subscriptionNumber });

  await emailService.sendSubscriptionResumed(subscription, subscription.user);

  res.json({
    success: true,
    message: 'Abonnement réactivé avec succès',
    data: resumed
  });
});

/* Les chèques de l'adhérent, dans l'ordre où la ferme les encaissera.
   C'est lui qui les a écrits : il a le droit de savoir ce que
   l'association en a fait, et surtout quand le prochain sera encaissé.
   Sans cela son espace lui annonce « reste 888 € » alors qu'il a remis
   son enveloppe le mois dernier.

   Champs choisis un par un : rien de ce qui relève de la tenue interne
   des comptes n'a de raison de descendre jusqu'au navigateur. */
const MEMBER_PAYMENTS = {
  select: {
    id: true,
    amount: true,
    method: true,
    status: true,
    dueDate: true,
    remittedAt: true,
    checkNumber: true
  },
  orderBy: { dueDate: 'asc' }
};

// MES CONTRATS (ADHÉRENT) — celui qui court, et le suivant s'il est déjà signé.
const getMySubscription = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const now = new Date();

  const [current, upcoming] = await Promise.all([
    prisma.subscription.findFirst({
      where: {
        userId,
        status: { in: ['ACTIVE', 'PAUSED'] },
        startDate: { lte: now },
        endDate: { gte: now }
      },
      orderBy: { startDate: 'desc' },
      include: {
        pickupLocation: true,
        pickups: {
          include: {
            weeklyBasket: {
              select: {
                weekNumber: true,
                year: true,
                distributionDate: true
              }
            }
          },
          orderBy: {
            pickupDate: 'desc'
          },
          take: 5
        },
        // Toutes les pauses de la saison, passées comprises : l'espace adhérent
        // affiche le solde de semaines restantes, qui serait faux si les pauses
        // déjà écoulées étaient filtrées.
        pauses: {
          orderBy: { startDate: 'asc' }
        },
        payments: MEMBER_PAYMENTS
      }
    }),
    // En attente de règlement compris : un renouvellement approuvé s'annonce aussi.
    prisma.subscription.findFirst({
      where: {
        userId,
        status: { in: ['ACTIVE', 'PAUSED', 'PENDING'] },
        startDate: { gt: now }
      },
      orderBy: { startDate: 'asc' },
      include: { payments: MEMBER_PAYMENTS }
    })
  ]);

  res.json({
    success: true,
    ...(!current && !upcoming && { message: 'Aucun abonnement actif' }),
    data: { current, upcoming }
  });
});

// STATISTIQUES ABONNEMENTS (ADMIN)
const getSubscriptionStats = asyncHandler(async (req, res) => {
  const [
    totalActive,
    totalPaused,
    totalCancelled,
    byType,
    bySize,
    solidarityCount,
    totalRevenue
  ] = await Promise.all([
    prisma.subscription.count({ where: { status: 'ACTIVE' } }),
    prisma.subscription.count({ where: { status: 'PAUSED' } }),
    prisma.subscription.count({ where: { status: 'CANCELLED' } }),
    prisma.subscription.groupBy({
      by: ['type'],
      where: { status: 'ACTIVE' },
      _count: true
    }),
    prisma.subscription.groupBy({
      by: ['basketSize'],
      where: { status: 'ACTIVE' },
      _count: true
    }),
    prisma.subscription.count({
      where: {
        status: 'ACTIVE',
        pricingType: 'SOLIDARITY'
      }
    }),
    prisma.subscription.aggregate({
      where: { status: { in: ['ACTIVE', 'PAUSED'] } },
      _sum: { paidAmount: true }
    })
  ]);

  res.json({
    success: true,
    data: {
      active: totalActive,
      paused: totalPaused,
      cancelled: totalCancelled,
      byType,
      bySize,
      solidarity: solidarityCount,
      revenue: totalRevenue._sum.paidAmount || 0
    }
  });
});

// GÉNÉRER LE CONTRAT PDF D'UN ABONNEMENT (ADMIN, OU L'ADHÉRENT SUR LE SIEN)
const generateContractFromSubscription = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // 1. Récupérer l'abonnement avec les relations nécessaires
  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          address: true
        }
      },
      pickupLocation: true,
      pricingGrid: true,
      request: { select: { paymentType: true, paymentMethod: true } },
      payments: { select: { method: true } }
    }
  });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  // Un adhérent ne peut télécharger que son propre contrat
  if (req.user.role !== 'ADMIN' && subscription.userId !== req.user.id) {
    throw new HttpForbiddenError('Accès refusé à ce contrat');
  }

  // 2. Contrat créé par l'équipe, sans demande ni règlement : un chèque.
  const { method, paymentType } = modaliteDuContrat(subscription.payments, subscription.request)
    ?? { method: 'CHEQUE', paymentType: '1' };

  // 3. Générer le PDF
  const pdfBuffer = await contractService.generateContract(subscription, subscription.user, paymentType, method);

  // 4. Renvoyer le PDF en inline pour affichage dans le navigateur
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="Contrat_${subscription.subscriptionNumber}_${subscription.user.lastName}.pdf"`);
  res.setHeader('Content-Length', pdfBuffer.length);
  res.setHeader('Cache-Control', 'no-cache');

  res.end(pdfBuffer, 'binary');
});

// EXPORT CSV DES ABONNEMENTS (ADMIN)
const CSV_TYPE = { ANNUAL: 'Annuel', DISCOVERY: 'Découverte' };
const CSV_SIZE = { SMALL: 'Petit', LARGE: 'Grand' };
const CSV_PRICING = { NORMAL: 'Normal', SOLIDARITY: 'Solidaire' };
const CSV_STATUS = { ACTIVE: 'Actif', PAUSED: 'En pause', PENDING: 'En attente', EXPIRED: 'Expiré', CANCELLED: 'Résilié' };

const CSV_HEADER = [
  'N° abonnement', 'Nom', 'Prénom', 'Email', 'Téléphone',
  'Type', 'Panier', 'Tarif', 'Début', 'Fin', 'Statut', 'Point de retrait',
  'Prix (€)', 'Réglé (€)', 'Reste dû (€)', 'Règlements', 'Retraits restants'
];

const CSV_INCLUDE = {
  user: { select: { firstName: true, lastName: true, email: true, phone: true } },
  pickupLocation: { select: { name: true } },
  _count: { select: { pickups: true, payments: true } }
};

const euroCell = (amount) => amount.toFixed(2).replace('.', ',');

// « Réglé » est paidAmount : chèques détenus et virements reçus, rien d'autre.
const csvRow = (sub) => [
  sub.subscriptionNumber,
  sub.user.lastName,
  sub.user.firstName,
  sub.user.email,
  sub.user.phone ?? '',
  CSV_TYPE[sub.type] ?? sub.type,
  CSV_SIZE[sub.basketSize] ?? sub.basketSize,
  CSV_PRICING[sub.pricingType] ?? sub.pricingType,
  parisNumericDate(sub.startDate),
  parisNumericDate(sub.endDate),
  CSV_STATUS[sub.status] ?? sub.status,
  sub.pickupLocation.name,
  euroCell(sub.price),
  euroCell(sub.paidAmount),
  euroCell(Math.max(0, sub.price - sub.paidAmount)),
  sub._count.payments,
  computeRemainingPickups({ deliveredWeeks: sub.deliveredWeeks, pickupsDone: sub._count.pickups })
];

const exportSubscriptions = asyncHandler(async (req, res) => {
  const subscriptions = await prisma.subscription.findMany({
    where: subscriptionListFilter(req.query),
    include: CSV_INCLUDE,
    orderBy: { createdAt: 'desc' }
  });

  const { status, type, pricingType, search } = req.query;

  await logAudit(req, 'EXPORT_SUBSCRIPTIONS', 'IMPORTANT', {
    type: 'SUBSCRIPTION',
    label: 'Liste des abonnements'
  }, { count: subscriptions.length, filters: { status, type, pricingType, search } });

  sendCsv(res, `abonnements_${parisIsoDay()}.csv`, toCsv(CSV_HEADER, subscriptions.map(csvRow)));
});

const exportSubscription = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    include: CSV_INCLUDE
  });

  if (!subscription) {
    throw new HttpNotFoundError('Abonnement introuvable');
  }

  await logAudit(req, 'EXPORT_SUBSCRIPTIONS', 'IMPORTANT', {
    type: 'SUBSCRIPTION',
    id,
    label: subscription.subscriptionNumber
  }, { count: 1 });

  sendCsv(res, `abonnement_${subscription.subscriptionNumber}.csv`, toCsv(CSV_HEADER, [csvRow(subscription)]));
});

export {
  getAllSubscriptions,
  getSubscriptionById,
  createSubscription,
  recordChequesReceived,
  recordTransferSchedule,
  updatePayment,
  remitCheques,
  getTreasuryCheques,
  cancelSubscription,
  pauseSubscription,
  resumeSubscription,
  getMySubscription,
  getPricing,
  getSubscriptionRequests,
  getSubscriptionStats,
  generateContractFromSubscription,
  exportSubscriptions,
  exportSubscription
};