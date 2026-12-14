import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import {
  HttpBadRequestError,
  HttpConflictError,
  HttpForbiddenError,
  HttpNotFoundError,
  httpStatusCodes
} from '../utils/httpErrors.js';
import {
  ExtraContractFiltersSchema,
  ExtraContractStatusSchema,
  ExtraContractOrderSchema,
  ExtraContractOrderPreviewSchema,
} from '../utils/validation.schemas.js';
import { parisIsoDay, parisLongDate, parisMidnight } from '../utils/parisDate.js';
import { CONTACT_EMAIL } from '../config/association.js';
import { needsContact, usersNeedingContact } from '../services/extraContract.service.js';
import { logAudit } from '../services/audit.service.js';
import emailService from '../services/email.service.js';
import {
  COMMANDE_PDF,
  loadContractOrder,
  renderExtraContractHtml,
  sendExtraContractPdf,
} from '../services/extraContractPdf.service.js';
import { acceptWithNumber, orderNumberPrefix } from '../services/extraContractNumber.service.js';
import { addMonths, canPayInTwo, isPaid, splitInTwo } from '../utils/extraContractPayments.js';

const MA_DEMANDE = { status: true, createdAt: true };
const DEMANDES_EN_COURS = ['PENDING', 'IN_PROGRESS'];
// Un accord tombe à la fermeture de la saison pour laquelle il a été donné.
const ACCORD_ECHU = { status: 'APPROVED', season: { status: 'CLOSED' } };

const CONTRATS_DANS_L_ORDRE = [{ createdAt: 'asc' }, { label: 'asc' }];

const MA_COMMANDE = {
  id: true,
  number: true,
  status: true,
  paymentMethod: true,
  paymentCount: true,
  notes: true,
  totalCents: true,
  createdAt: true,
  processedAt: true,
  signedAt: true,
  season: { select: { id: true, contractId: true, label: true, chequePayee: true } },
  lines: {
    select: {
      productId: true,
      dateId: true,
      quantity: true,
      unitPriceCents: true,
      product: { select: { family: true, label: true } },
      date: { select: { date: true } },
    },
    orderBy: [{ date: { date: 'asc' } }, { product: { position: 'asc' } }],
  },
  payments: {
    select: { id: true, amountCents: true, status: true, dueDate: true, date: { select: { date: true } } },
  },
};

// Règlements dans l'ordre du contrat : celui de la première livraison, puis celui à date propre.
const aplatir = ({ lines, payments = [], ...commande }) => ({
  ...commande,
  paid: commande.status === 'ACCEPTED' && isPaid(payments),
  lines: lines.map(({ product, date, ...ligne }) => ({ ...ligne, date: date.date, family: product.family, label: product.label })),
  payments: [...payments]
    .sort((a, b) => Number(Boolean(b.date)) - Number(Boolean(a.date)))
    .map(({ date, dueDate, ...reglement }) => ({ ...reglement, dueDate: date?.date ?? dueDate })),
});

// Un contrat éteint n'existe pas pour l'adhérent.
async function contratDemande(req) {
  const contrat = await prisma.extraContract.findUnique({
    where: { slug: req.params.slug },
    select: { id: true, isVisible: true, slug: true, label: true },
  });
  if (!contrat?.isVisible) throw new HttpNotFoundError('Contrat introuvable');
  return contrat;
}

/* La commande qui compte : celle de la saison ouverte, sauf retirée ; sans saison
   ouverte, la dernière acceptée dont une livraison reste à venir, aujourd'hui compris. */
function commandeQuiCompte(commandes, contractId, saison, debutDuJour) {
  const duContrat = commandes.filter((commande) => commande.season.contractId === contractId);
  if (saison) {
    const derniere = duContrat.find((commande) => commande.season.id === saison.id);
    return derniere && derniere.status !== 'WITHDRAWN' ? derniere : null;
  }
  return duContrat.find((commande) => commande.status === 'ACCEPTED'
    && commande.lines.some((ligne) => ligne.date.date >= debutDuJour)) ?? null;
}

// Chaque contrat, son état, la demande et la commande de l'adhérent : le navigateur n'a rien à décider.
export const getMyExtraContracts = asyncHandler(async (req, res) => {
  const now = new Date();
  const [contactRequired, contrats, demandes, saisons, commandes] = await Promise.all([
    needsContact(req.user.id, now),
    prisma.extraContract.findMany({ orderBy: CONTRATS_DANS_L_ORDRE, select: { id: true, slug: true, label: true, isVisible: true } }),
    prisma.extraContractRequest.findMany({
      where: { userId: req.user.id, NOT: ACCORD_ECHU },
      select: { contractId: true, ...MA_DEMANDE },
    }),
    prisma.extraContractSeason.findMany({ where: { status: 'OPEN' }, select: { id: true, contractId: true, label: true } }),
    prisma.extraContractOrder.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, select: MA_COMMANDE }),
  ]);
  const debutDuJour = parisMidnight(parisIsoDay(now));

  // Un contrat éteint reste sous les yeux de qui y a une commande qui compte.
  const data = contrats.flatMap(({ id, slug, label, isVisible }) => {
    const demande = demandes.find((d) => d.contractId === id);
    const saison = saisons.find((s) => s.contractId === id);
    const commande = commandeQuiCompte(commandes, id, saison, debutDuJour);
    if (!isVisible && !commande) return [];
    return {
      slug,
      label,
      contactRequired,
      myRequest: demande ? { status: demande.status, createdAt: demande.createdAt } : null,
      season: saison ? { id: saison.id, label: saison.label } : null,
      myOrder: commande ? aplatir(commande) : null,
    };
  });

  res.json({ success: true, data });
});

async function verifierEngagement(req, refusEmail) {
  if (!req.user.emailVerified) throw new HttpForbiddenError(refusEmail);
  // Ton neutre : la réponse ne nomme jamais le partenaire.
  if (await needsContact(req.user.id, new Date())) {
    throw new HttpForbiddenError(
      `Pour ce contrat, l'équipe fait le point avec vous : écrivez-nous à ${CONTACT_EMAIL}.`,
      'CONTACT_REQUIRED'
    );
  }
}

export const expressInterest = asyncHandler(async (req, res) => {
  const contrat = await contratDemande(req);
  const userId = req.user.id;

  await verifierEngagement(req, 'Confirmez votre adresse email avant de faire votre demande.');

  const select = { id: true, ...MA_DEMANDE };
  let demande;
  let creee = false;
  let nouvelle = true;
  try {
    demande = await prisma.extraContractRequest.create({ data: { userId, contractId: contrat.id }, select });
    creee = true;
  } catch (error) {
    if (error.code !== 'P2002') throw error;
    // Après un refus ou un accord échu : retour en attente à la date du jour, note de l'équipe gardée.
    const { count } = await prisma.extraContractRequest.updateMany({
      where: { userId, contractId: contrat.id, OR: [{ status: 'REJECTED' }, ACCORD_ECHU] },
      data: { status: 'PENDING', processedAt: null, processedBy: null, seasonId: null, createdAt: new Date() },
    });
    nouvelle = count > 0;
    demande = await prisma.extraContractRequest.findUnique({
      where: { userId_contractId: { userId, contractId: contrat.id } },
      select,
    });
  }

  if (nouvelle && demande) {
    await emailService.sendExtraContractRequestNotice({ id: demande.id, createdAt: demande.createdAt, user: req.user, contract: contrat });
  }

  res.status(creee ? httpStatusCodes.CREATED : httpStatusCodes.OK).json({
    success: true,
    data: demande && { status: demande.status, createdAt: demande.createdAt },
    message: nouvelle ? 'Demande enregistrée.' : 'Demande déjà enregistrée.',
  });
});

// Seule une demande sans décision se retire ; un accord échu ne retient plus rien.
export const withdrawInterest = asyncHandler(async (req, res) => {
  const contrat = await contratDemande(req);
  const cle = { userId: req.user.id, contractId: contrat.id };

  const { count } = await prisma.extraContractRequest.deleteMany({
    where: { ...cle, OR: [{ status: { in: DEMANDES_EN_COURS } }, ACCORD_ECHU] },
  });

  if (!count) {
    const demande = await prisma.extraContractRequest.findUnique({ where: { userId_contractId: cle }, select: { status: true } });
    if (demande?.status === 'APPROVED') {
      throw new HttpConflictError(`Votre demande est acceptée : pour y renoncer, écrivez-nous à ${CONTACT_EMAIL}.`);
    }
    if (demande?.status === 'REJECTED') throw new HttpConflictError('Votre demande n\'a pas été retenue : rien à retirer.');
  }

  res.json({ success: true, message: 'Demande retirée.' });
});

// COMMANDES DE L'ADHÉRENT

// Le formulaire se recharge sur ce code : saison fermée, prix, date ou produit changés depuis son ouverture.
const SAISON_CHANGEE = 'SEASON_CHANGED';
const COMMANDES_VIVANTES = ['PENDING', 'ACCEPTED'];
const INT_MAX = 2147483647;

const sansAccord = () => new HttpForbiddenError('Ce contrat se remplit une fois votre demande acceptée par l\'équipe.', 'REQUEST_REQUIRED');
const accordSur = (client, userId, contractId, seasonId) => client.extraContractRequest.count({
  where: { userId, contractId, status: 'APPROVED', seasonId },
});

/* La saison ouverte : seulement les livraisons à venir, commandables jusqu'à la veille.
   Elle se lit avec l'accord de cette saison, ou une commande en cours sur elle. */
export const getOpenSeason = asyncHandler(async (req, res) => {
  const contrat = await contratDemande(req);

  const saison = await prisma.extraContractSeason.findFirst({
    where: { contractId: contrat.id, status: 'OPEN' },
    select: {
      id: true,
      label: true,
      maxPaymentCount: true,
      chequePayee: true,
      producer: { select: { name: true, address: true, postalCode: true, city: true, email: true } },
      dates: { where: { date: { gt: new Date() } }, orderBy: { date: 'asc' }, select: { id: true, date: true } },
      products: {
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, family: true, label: true, description: true, unitPriceCents: true },
      },
    },
  });

  if (saison) {
    const [accord, commandes] = await Promise.all([
      accordSur(prisma, req.user.id, contrat.id, saison.id),
      prisma.extraContractOrder.count({ where: { userId: req.user.id, seasonId: saison.id, status: { in: COMMANDES_VIVANTES } } }),
    ]);
    if (!accord && !commandes) throw sansAccord();
  }

  res.json({ success: true, data: { season: saison } });
});

// Ce que disent les deux courriels de la signature : l'adhérent, la ferme, le contrat.
const COMMANDE_SIGNEE = {
  ...MA_COMMANDE,
  user: { select: { firstName: true, lastName: true, email: true } },
  season: {
    select: {
      id: true,
      contractId: true,
      label: true,
      chequePayee: true,
      contract: { select: { label: true } },
      producer: { select: { name: true, address: true, postalCode: true, city: true, email: true } },
    },
  },
};

/* 1er règlement à la première livraison commandée ; en 2 fois, le 2e un mois
   plus tard, même quantième. */
function reglementsALaSignature({ paymentCount, totalCents }, premiereLivraison) {
  if (paymentCount !== 2) return [{ dateId: premiereLivraison.id, amountCents: totalCents }];

  const [premier, second] = splitInTwo(totalCents);
  return [
    { dateId: premiereLivraison.id, amountCents: premier },
    { dueDate: parisMidnight(addMonths(parisIsoDay(premiereLivraison.date), 1)), amountCents: second },
  ];
}

function lireCommande(body, schema) {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { lines } = parsed.data;
  if (new Set(lines.map((ligne) => `${ligne.productId}|${ligne.dateId}`)).size !== lines.length) {
    throw new HttpBadRequestError('Un produit apparaît deux fois pour la même livraison');
  }
  return parsed.data;
}

/* La commande confrontée à la saison ouverte et à l'accord de l'équipe, pour
   l'aperçu comme pour la signature : lignes au prix du jour, total, livraisons
   commandées dans l'ordre. */
async function commandeVerifiee(client, contrat, userId, { seasonId, paymentCount, expectedTotalCents, lines }) {
  const now = new Date();
  const saison = await client.extraContractSeason.findFirst({
    where: { contractId: contrat.id, status: 'OPEN' },
    include: { dates: true, products: true },
  });
  if (!saison || saison.id !== seasonId) {
    throw new HttpConflictError('Cette saison n\'est plus ouverte aux commandes : rechargez la page', SAISON_CHANGEE);
  }
  if (!(await accordSur(client, userId, contrat.id, saison.id))) throw sansAccord();
  if (paymentCount > saison.maxPaymentCount) {
    throw new HttpBadRequestError(`Règlement en ${saison.maxPaymentCount} fois au plus`);
  }

  const vivante = await client.extraContractOrder.findFirst({
    where: { userId, seasonId, status: { in: COMMANDES_VIVANTES } },
    select: { status: true },
  });
  if (vivante) {
    throw new HttpConflictError(vivante.status === 'PENDING'
      ? 'Vous avez déjà une commande en attente pour cette saison : retirez-la pour en envoyer une autre'
      : 'Votre contrat pour cette saison est déjà validé');
  }

  const produits = new Map(saison.products.map((produit) => [produit.id, produit]));
  const dates = new Map(saison.dates.map((date) => [date.id, date]));
  const lignes = lines.map(({ productId, dateId, quantity }) => {
    const produit = produits.get(productId);
    const date = dates.get(dateId);
    if (!produit || !date) {
      throw new HttpConflictError('Un produit ou une livraison de votre commande n\'est plus proposé : rechargez la page', SAISON_CHANGEE);
    }
    if (date.date <= now) {
      throw new HttpConflictError(`La livraison du ${parisLongDate(date.date)} ne se commande plus : rechargez la page`, SAISON_CHANGEE);
    }
    return { productId, dateId, quantity, unitPriceCents: produit.unitPriceCents };
  });

  const totalCents = lignes.reduce((total, ligne) => total + ligne.quantity * ligne.unitPriceCents, 0);
  if (totalCents > INT_MAX) throw new HttpBadRequestError('Commande trop importante');
  // Le prix figé est celui que le formulaire a montré : s'il a bougé entre-temps, l'adhérent revoit sa commande.
  if (totalCents !== expectedTotalCents) {
    throw new HttpConflictError('Les prix ont changé depuis l\'ouverture du formulaire : vérifiez votre commande', SAISON_CHANGEE);
  }

  if (paymentCount === 2 && !canPayInTwo(totalCents)) {
    throw new HttpBadRequestError('Commande trop petite pour un règlement en 2 fois.');
  }

  const commandees = saison.dates
    .filter((date) => lignes.some((ligne) => ligne.dateId === date.id))
    .sort((a, b) => a.date - b.date);
  return { saison, produits, lignes, totalCents, commandees };
}

// APERÇU : le contrat de la cliente rempli, sans numéro ni date ; rien ne s'écrit.
export const previewExtraContractOrder = asyncHandler(async (req, res) => {
  const contrat = await contratDemande(req);
  await verifierEngagement(req, 'Confirmez votre adresse email avant de commander.');
  const commande = lireCommande(req.body, ExtraContractOrderPreviewSchema);

  const { saison, produits, lignes, totalCents } = await commandeVerifiee(prisma, contrat, req.user.id, commande);
  const [user, contexte] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id }, select: COMMANDE_PDF.user.select }),
    prisma.extraContractSeason.findUnique({ where: { id: saison.id }, select: COMMANDE_PDF.season.select }),
  ]);

  const html = renderExtraContractHtml({
    number: '',
    paymentCount: commande.paymentCount,
    paymentMethod: commande.paymentMethod,
    notes: commande.notes,
    totalCents,
    processedAt: null,
    user,
    season: contexte,
    lines: lignes.map((ligne) => {
      const { family, label, description, position } = produits.get(ligne.productId);
      return { ...ligne, product: { family, label, description, position } };
    }),
  });

  res.json({ success: true, data: { html } });
});

/* SIGNATURE : la case cochée valide le contrat, avec son numéro et ses règlements.
   Un contrat renvoyé en correction se signe à nouveau sous son numéro. */
export const createExtraContractOrder = asyncHandler(async (req, res) => {
  const contrat = await contratDemande(req);
  await verifierEngagement(req, 'Confirmez votre adresse email avant de commander.');
  const saisie = lireCommande(req.body, ExtraContractOrderSchema);
  const { seasonId, paymentMethod, paymentCount, notes } = saisie;

  const userId = req.user.id;

  // Verrou par adhérent : deux envois simultanés ne font pas deux commandes vivantes.
  const { id } = await acceptWithNumber(async (tx, numberFor) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extra-contract-order-${userId}`}))`;

    const { saison, lignes, totalCents, commandees } = await commandeVerifiee(tx, contrat, userId, saisie);
    const premiereDeLaSaison = saison.dates.reduce((premiere, date) => (date.date < premiere.date ? date : premiere));
    const signedAt = new Date();
    // processedAt : l'instant où la commande devient le contrat, lu par le PDF et les rappels.
    const signature = {
      paymentMethod,
      paymentCount,
      notes,
      totalCents,
      status: 'ACCEPTED',
      signedAt,
      processedAt: signedAt,
      payments: { create: reglementsALaSignature({ paymentCount, totalCents }, commandees[0]) },
    };

    const rouvert = await tx.extraContractOrder.findFirst({ where: { userId, seasonId, status: 'REOPENED' }, select: { id: true } });
    if (rouvert) {
      return tx.extraContractOrder.update({
        where: { id: rouvert.id },
        data: { ...signature, lines: { deleteMany: {}, create: lignes } },
        select: { id: true },
      });
    }

    const { numberPrefix } = await tx.extraContract.findUnique({ where: { id: contrat.id }, select: { numberPrefix: true } });
    return tx.extraContractOrder.create({
      data: {
        ...signature,
        userId,
        seasonId,
        number: await numberFor(orderNumberPrefix(numberPrefix, premiereDeLaSaison.date)),
        lines: { create: lignes },
      },
      select: { id: true },
    });
  }).catch((erreur) => {
    // Date ou produit retiré par l'équipe pendant l'envoi.
    if (erreur?.code === 'P2003') {
      throw new HttpConflictError('Un produit ou une livraison de votre commande n\'est plus proposé : rechargez la page', SAISON_CHANGEE);
    }
    throw erreur;
  });

  const signee = aplatir(await prisma.extraContractOrder.findUnique({ where: { id }, select: COMMANDE_SIGNEE }));
  const { user, season: { contract: _contrat, producer: _ferme, ...season }, ...commande } = signee;

  await logAudit(req, 'SIGN_EXTRA_CONTRACT_ORDER', 'IMPORTANT', { type: 'EXTRA_CONTRACT_ORDER', id, label: user.email }, {
    number: commande.number,
    seasonId: season.id,
    totalCents: commande.totalCents,
    paymentMethod: commande.paymentMethod,
    payments: commande.payments.map(({ amountCents, dueDate }) => ({ amountCents, dueDate })),
  });
  await emailService.sendExtraContractOrderSigned(signee);
  await emailService.sendExtraContractOrderNotice(signee);

  res.status(httpStatusCodes.CREATED).json({
    success: true,
    message: `Contrat validé : n° ${commande.number}. Le récapitulatif vous est envoyé par email.`,
    data: { ...commande, season },
  });
});

export const getMyExtraContractOrders = asyncHandler(async (req, res) => {
  const commandes = await prisma.extraContractOrder.findMany({
    where: { userId: req.user.id },
    orderBy: { createdAt: 'desc' },
    select: MA_COMMANDE,
  });

  res.json({ success: true, data: commandes.map(aplatir) });
});

// Seule une commande d'avant la signature, encore en attente, se retire : validée, elle est le contrat.
export const withdrawExtraContractOrder = asyncHandler(async (req, res) => {
  const where = { id: req.params.id, userId: req.user.id };

  const { count } = await prisma.extraContractOrder.updateMany({
    where: { ...where, status: 'PENDING' },
    data: { status: 'WITHDRAWN' },
  });

  if (!count) {
    const commande = await prisma.extraContractOrder.findFirst({ where, select: { status: true } });
    if (!commande) throw new HttpNotFoundError('Commande introuvable');
    if (commande.status === 'ACCEPTED') {
      throw new HttpConflictError(`Votre contrat est validé : pour le modifier, écrivez-nous à ${CONTACT_EMAIL}.`);
    }
    if (commande.status === 'REJECTED') throw new HttpConflictError('Cette commande a été refusée : rien à retirer');
    return res.json({ success: true, message: 'Commande déjà retirée.' });
  }

  res.json({ success: true, message: 'Commande retirée.' });
});

// CONTRAT PDF : l'adhérent, sur sa commande acceptée.
export const downloadMyExtraContract = asyncHandler(async (req, res) => {
  await sendExtraContractPdf(res, await loadContractOrder({ id: req.params.id, userId: req.user.id }));
});

// Les intérêts d'un compte supprimé attendent la purge : l'équipe ne les voit plus.
const COMPTE_VIVANT = { user: { deletedAt: null } };

export const getAllExtraContractRequests = asyncHandler(async (req, res) => {
  const parsed = ExtraContractFiltersSchema.safeParse(req.query);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { contract, status } = parsed.data;

  const [contrats, lignes, enCours] = await Promise.all([
    prisma.extraContract.findMany({
      orderBy: CONTRATS_DANS_L_ORDRE,
      select: {
        id: true,
        slug: true,
        label: true,
        productLabel: true,
        numberPrefix: true,
        isVisible: true,
        producer: { select: { id: true, name: true } },
        _count: { select: { seasons: true } },
      },
    }),
    prisma.extraContractRequest.findMany({
      where: { ...COMPTE_VIVANT, ...(contract && { contract: { slug: contract } }), ...(status && { status }) },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        contract: { select: { slug: true } },
        status: true,
        adminNotes: true,
        processedAt: true,
        createdAt: true,
        season: { select: { id: true, label: true, status: true } },
        userId: true,
        user: { select: { firstName: true, lastName: true, email: true, phone: true } },
      },
    }),
    prisma.extraContractRequest.groupBy({
      by: ['contractId'],
      where: { ...COMPTE_VIVANT, status: { in: ['PENDING', 'IN_PROGRESS'] } },
      _count: { _all: true },
    }),
  ]);

  const solidaires = await usersNeedingContact([...new Set(lignes.map((ligne) => ligne.userId))], new Date());

  const requests = lignes.map(({ userId, user, ...ligne }) => ({ ...ligne, ...user, solidarity: solidaires.has(userId) }));
  const contracts = contrats.map(({ _count, ...contrat }) => ({
    ...contrat,
    seasonsCount: _count.seasons,
    interested: enCours.find((groupe) => groupe.contractId === contrat.id)?._count._all ?? 0,
  }));

  res.json({ success: true, data: { contracts, requests } });
});

const GESTES = {
  IN_PROGRESS: { message: 'Demande mise à l\'étude.', courriel: 'sendExtraContractRequestInProgress' },
  APPROVED: { message: 'Demande acceptée.', audit: 'ACCEPT_EXTRA_CONTRACT_REQUEST', courriel: 'sendExtraContractRequestApproved' },
  REJECTED: { message: 'Demande refusée.', audit: 'REJECT_EXTRA_CONTRACT_REQUEST', courriel: 'sendExtraContractRequestRejected' },
};

const DECISION_PRISE = {
  APPROVED: 'Cette demande est déjà acceptée : la décision ne se change plus',
  REJECTED: 'Cette demande est déjà refusée : la décision ne se change plus',
  IN_PROGRESS: 'Une demande à l\'étude ne revient pas en attente',
};

const DEMANDE_SUIVIE = { id: true, status: true, adminNotes: true, processedAt: true, season: { select: { id: true, label: true, status: true } } };

/* Une demande en attente ou à l'étude se met à l'étude, s'accepte ou se refuse ;
   la décision est définitive. Le même statut renvoyé n'écrit que les notes. */
export const updateExtraContractRequestStatus = asyncHandler(async (req, res) => {
  const corps = req.body ?? {};
  const parsed = ExtraContractStatusSchema.safeParse(corps);
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  const { status, adminNotes } = parsed.data;

  const demande = await prisma.extraContractRequest.findUnique({
    where: { id: req.params.id },
    select: {
      id: true,
      status: true,
      contractId: true,
      user: { select: { email: true, firstName: true } },
      contract: { select: { label: true, slug: true } },
    },
  });
  if (!demande) throw new HttpNotFoundError('Demande introuvable');

  // Un champ vidé efface la note ; un champ absent la garde.
  const notes = 'adminNotes' in corps ? { adminNotes: adminNotes ?? null } : {};

  if (status === demande.status) {
    try {
      const data = await prisma.extraContractRequest.update({ where: { id: demande.id }, data: notes, select: DEMANDE_SUIVIE });
      return res.json({ success: true, data, message: 'Notes enregistrées.' });
    } catch (error) {
      // Retirée par l'adhérent entre la lecture et l'écriture.
      if (error.code === 'P2025') throw new HttpNotFoundError('Demande introuvable');
      throw error;
    }
  }

  if (!DEMANDES_EN_COURS.includes(demande.status) || status === 'PENDING') {
    throw new HttpConflictError(DECISION_PRISE[demande.status]);
  }

  const data = await prisma.$transaction(async (tx) => {
    let seasonId = null;
    if (status === 'APPROVED') {
      // Verrou de l'ouverture des saisons : l'accord vaut pour la saison ouverte, sinon pour la suivante à ouvrir.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extra-contract-season-${demande.contractId}`}))`;
      const ouverte = await tx.extraContractSeason.findFirst({
        where: { contractId: demande.contractId, status: 'OPEN' },
        select: { id: true },
      });
      seasonId = ouverte?.id ?? null;
    }

    const { count } = await tx.extraContractRequest.updateMany({
      where: { id: demande.id, status: demande.status },
      data: { status, ...notes, seasonId, processedAt: new Date(), processedBy: req.user.id },
    });
    if (!count) {
      if (!(await tx.extraContractRequest.count({ where: { id: demande.id } }))) throw new HttpNotFoundError('Demande introuvable');
      throw new HttpConflictError('La demande a changé pendant votre geste : rechargez la page');
    }
    return tx.extraContractRequest.findUnique({ where: { id: demande.id }, select: DEMANDE_SUIVIE });
  });

  const geste = GESTES[status];
  if (geste.audit) {
    await logAudit(req, geste.audit, 'IMPORTANT', { type: 'EXTRA_CONTRACT_REQUEST', id: demande.id, label: demande.user.email }, {
      contract: demande.contract.label,
      seasonId: data.season?.id ?? null,
    });
  }
  await emailService[geste.courriel]({ id: demande.id, user: demande.user, contract: demande.contract, season: data.season });

  res.json({ success: true, data, message: geste.message });
});
