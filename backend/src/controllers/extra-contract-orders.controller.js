import { prisma } from '../config/database.js';
import { asyncHandler } from '../middlewares/error.middleware.js';
import { HttpBadRequestError, HttpConflictError, HttpNotFoundError } from '../utils/httpErrors.js';
import { logAudit } from '../services/audit.service.js';
import { confirmPassword } from '../services/reauth.service.js';
import emailService from '../services/email.service.js';
import { usersNeedingContact } from '../services/extraContract.service.js';
import { acceptWithNumber, orderNumberPrefix } from '../services/extraContractNumber.service.js';
import { seasonSummary, summaryCsv } from '../services/extraContractSummary.service.js';
import { loadContractOrder, sendExtraContractPdf } from '../services/extraContractPdf.service.js';
import { parisIsoDay, parisLongDate, parisMidnight } from '../utils/parisDate.js';
import { isPaid, secondPaymentWindow, splitInTwo } from '../utils/extraContractPayments.js';
import { sendCsv, toCsv } from '../utils/csv.js';
import {
  ExtraContractOrderAcceptSchema,
  ExtraContractOrderCancelSchema,
  ExtraContractOrderDecisionSchema,
  ExtraContractOrderReopenSchema,
  ExtraContractPaymentUpdateSchema,
} from '../utils/validation.schemas.js';

// Les commandes d'un compte supprimé attendent la purge : l'équipe ne les voit plus.
const COMPTE_VIVANT = { user: { deletedAt: null } };

const COMMANDE = {
  id: true,
  number: true,
  status: true,
  paymentCount: true,
  paymentMethod: true,
  notes: true,
  adminNotes: true,
  totalCents: true,
  createdAt: true,
  processedAt: true,
  signedAt: true,
  cancelledAt: true,
  reopenedAt: true,
  userId: true,
  user: { select: { firstName: true, lastName: true, email: true, phone: true } },
  season: {
    select: {
      id: true,
      label: true,
      chequePayee: true,
      contract: { select: { label: true, slug: true } },
      producer: { select: { name: true, address: true, postalCode: true, city: true, email: true } },
    },
  },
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
const aplatir = ({ lines, payments, userId: _userId, ...commande }) => ({
  ...commande,
  paid: commande.status === 'ACCEPTED' && isPaid(payments),
  lines: lines.map(({ product, date, ...ligne }) => ({ ...ligne, date: date.date, family: product.family, label: product.label })),
  payments: [...payments]
    .sort((a, b) => Number(Boolean(b.date)) - Number(Boolean(a.date)))
    .map(({ date, dueDate, ...reglement }) => ({ ...reglement, atDelivery: Boolean(date), dueDate: date?.date ?? dueDate })),
});

const PAS_EN_ATTENTE = {
  ACCEPTED: 'Cette commande est déjà acceptée',
  REJECTED: 'Cette commande a été refusée',
  WITHDRAWN: 'L\'adhérent a retiré cette commande',
};

const pasEnAttente = (status) => new HttpConflictError(PAS_EN_ATTENTE[status] ?? 'Cette commande n\'attend plus de décision');

const valider = (schema, body) => {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new HttpBadRequestError(parsed.error.issues[0].message);
  return parsed.data;
};

const livraisonsPassees = (dates, now) => dates.filter((date) => date <= now);

function refusLivraisonPassee(dates) {
  const jours = dates.map(parisLongDate).join(', du ');
  const phrase = dates.length > 1 ? `Les livraisons du ${jours} sont passées` : `La livraison du ${jours} est passée`;
  return new HttpConflictError(`${phrase} : cette commande ne peut plus être acceptée. Refusez-la, l'adhérent pourra en renvoyer une.`);
}

/* 1er règlement à la première livraison commandée ; en 2 fois, le 2e à la date
   choisie par l'équipe, 1 à 2 mois plus tard. */
function reglements({ paymentCount, totalCents }, premiereLivraison, jourDuSecond) {
  if (paymentCount !== 2) return [{ dateId: premiereLivraison.id, amountCents: totalCents }];
  if (!jourDuSecond) throw new HttpBadRequestError('Date du 2e règlement requise');

  const { from, to } = secondPaymentWindow(parisIsoDay(premiereLivraison.date));
  if (jourDuSecond < from || jourDuSecond > to) {
    throw new HttpBadRequestError(`Le 2e règlement tombe entre le ${parisLongDate(parisMidnight(from))} et le ${parisLongDate(parisMidnight(to))}, 1 à 2 mois après la première livraison.`);
  }

  const [premier, second] = splitInTwo(totalCents);
  return [
    { dateId: premiereLivraison.id, amountCents: premier },
    { dueDate: parisMidnight(jourDuSecond), amountCents: second },
  ];
}

const decision = (req, status, adminNotes) => ({
  status,
  ...(adminNotes !== undefined && { adminNotes }),
  processedAt: new Date(),
  processedBy: req.user.id,
});

const cible = (commande) => ({ type: 'EXTRA_CONTRACT_ORDER', id: commande.id, label: commande.user.email });

async function commandeDeLaSaison(req) {
  const commande = await prisma.extraContractOrder.findFirst({
    where: { id: req.params.orderId, seasonId: req.params.id, ...COMPTE_VIVANT },
    select: { id: true, userId: true },
  });
  if (!commande) throw new HttpNotFoundError('Commande introuvable');
  return commande;
}

// LISTE (ADMIN) : toutes les commandes de la saison, la plus ancienne d'abord.
export const listSeasonOrders = asyncHandler(async (req, res) => {
  const saison = await prisma.extraContractSeason.findUnique({
    where: { id: req.params.id },
    select: { id: true, label: true, status: true, chequePayee: true, contract: { select: { slug: true, label: true } } },
  });
  if (!saison) throw new HttpNotFoundError('Saison introuvable');

  const commandes = await prisma.extraContractOrder.findMany({
    where: { seasonId: saison.id, ...COMPTE_VIVANT },
    orderBy: { createdAt: 'asc' },
    select: COMMANDE,
  });

  const now = new Date();
  const solidaires = await usersNeedingContact([...new Set(commandes.map((commande) => commande.userId))], now);

  const orders = commandes.map(({ season: _season, ...commande }) => ({
    ...aplatir(commande),
    solidarity: solidaires.has(commande.userId),
    pastDelivery: commande.status === 'PENDING' && commande.lines.some((ligne) => ligne.date.date <= now),
  }));

  res.json({ success: true, data: { season: saison, orders } });
});

export const acceptSeasonOrder = asyncHandler(async (req, res) => {
  const { adminNotes, secondPaymentDate } = valider(ExtraContractOrderAcceptSchema, req.body);
  const { id, userId } = await commandeDeLaSaison(req);

  // Une requête à la fois dans la transaction : l'adapter pg n'en accepte pas deux en parallèle.
  await acceptWithNumber(async (tx, numberFor) => {
    // Même verrou que l'envoi d'une commande par l'adhérent.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extra-contract-order-${userId}`}))`;

    const actuelle = await tx.extraContractOrder.findUnique({
      where: { id },
      select: { status: true, seasonId: true, paymentCount: true, totalCents: true },
    });
    if (!actuelle) throw new HttpNotFoundError('Commande introuvable');
    if (actuelle.status !== 'PENDING') throw pasEnAttente(actuelle.status);

    const livraisons = await tx.extraContractDate.findMany({
      where: { lines: { some: { orderId: id } } },
      orderBy: { date: 'asc' },
      select: { id: true, date: true },
    });
    const passees = livraisonsPassees(livraisons.map((livraison) => livraison.date), new Date());
    if (passees.length) throw refusLivraisonPassee(passees);
    const aCreer = reglements(actuelle, livraisons[0], secondPaymentDate);

    const { contractId } = await tx.extraContractSeason.findUnique({ where: { id: actuelle.seasonId }, select: { contractId: true } });
    const { numberPrefix } = await tx.extraContract.findUnique({ where: { id: contractId }, select: { numberPrefix: true } });
    const premiere = await tx.extraContractDate.findFirst({
      where: { seasonId: actuelle.seasonId },
      orderBy: { date: 'asc' },
      select: { date: true },
    });
    const number = await numberFor(orderNumberPrefix(numberPrefix, premiere.date));

    // Conditionnelle : le retrait par l'adhérent ne prend pas le verrou.
    const { count } = await tx.extraContractOrder.updateMany({
      where: { id, status: 'PENDING' },
      data: { ...decision(req, 'ACCEPTED', adminNotes), number },
    });
    if (!count) {
      const { status } = await tx.extraContractOrder.findUnique({ where: { id }, select: { status: true } });
      throw pasEnAttente(status);
    }

    for (const reglement of aCreer) {
      await tx.extraContractPayment.create({ data: { orderId: id, ...reglement } });
    }
  });

  const commande = await prisma.extraContractOrder.findUnique({ where: { id }, select: COMMANDE });

  const acceptee = aplatir(commande);
  await logAudit(req, 'ACCEPT_EXTRA_CONTRACT_ORDER', 'IMPORTANT', cible(commande), {
    number: commande.number,
    seasonId: commande.season.id,
    totalCents: commande.totalCents,
    paymentMethod: commande.paymentMethod,
    payments: acceptee.payments.map(({ amountCents, dueDate }) => ({ amountCents, dueDate })),
  });
  await emailService.sendExtraContractOrderAccepted(acceptee);

  res.json({
    success: true,
    message: `Commande acceptée : n° ${commande.number}.`,
    data: { id: commande.id, status: commande.status, number: commande.number },
  });
});

export const rejectSeasonOrder = asyncHandler(async (req, res) => {
  const { adminNotes } = valider(ExtraContractOrderDecisionSchema, req.body);
  const { id } = await commandeDeLaSaison(req);

  const { count } = await prisma.extraContractOrder.updateMany({
    where: { id, status: 'PENDING' },
    data: decision(req, 'REJECTED', adminNotes),
  });

  const commande = await prisma.extraContractOrder.findUnique({ where: { id }, select: COMMANDE });
  if (!count) throw pasEnAttente(commande.status);

  await logAudit(req, 'REJECT_EXTRA_CONTRACT_ORDER', 'IMPORTANT', cible(commande), {
    seasonId: commande.season.id,
    totalCents: commande.totalCents,
  });
  await emailService.sendExtraContractOrderRejected(aplatir(commande));

  res.json({
    success: true,
    message: 'Commande refusée.',
    data: { id: commande.id, status: commande.status, number: commande.number },
  });
});

const pasAnnulable = (status) => new HttpConflictError(status === 'CANCELLED'
  ? 'Ce contrat est déjà annulé'
  : 'Seul un contrat validé s\'annule');

// Un contrat en correction s'annule comme un contrat validé : sinon, jamais signé à nouveau, il le resterait.
const ANNULABLES = ['ACCEPTED', 'REOPENED'];

/* ANNULATION D'UN CONTRAT SIGNÉ (ADMIN), à tout moment, avec le mot de passe :
   les règlements attendus passent annulés, ceux en main, remis ou reçus restent
   tels quels ; l'accord de la saison tombe, l'adhérent refera une demande. */
export const cancelSeasonOrder = asyncHandler(async (req, res) => {
  const { password } = valider(ExtraContractOrderCancelSchema, req.body);

  const visee = await prisma.extraContractOrder.findFirst({
    where: { id: req.params.orderId, seasonId: req.params.id, ...COMPTE_VIVANT },
    select: { id: true, status: true, userId: true, user: { select: { email: true } } },
  });
  if (!visee) throw new HttpNotFoundError('Commande introuvable');
  if (!ANNULABLES.includes(visee.status)) throw pasAnnulable(visee.status);

  await confirmPassword(req, password, {
    cible: cible(visee),
    details: { orderId: visee.id },
    refus: 'le contrat n\'a pas été annulé',
    action: 'FAILED_EXTRA_CONTRACT_ORDER_REAUTH',
  });

  const { annules, accordRetire } = await prisma.$transaction(async (tx) => {
    // Même verrou que la signature : un contrat en correction ne se signe pas pendant qu'on l'annule.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extra-contract-order-${visee.userId}`}))`;
    const maintenant = new Date();
    const { count } = await tx.extraContractOrder.updateMany({
      where: { id: visee.id, status: { in: ANNULABLES } },
      data: { status: 'CANCELLED', cancelledAt: maintenant },
    });
    if (!count) {
      const { status } = await tx.extraContractOrder.findUnique({ where: { id: visee.id }, select: { status: true } });
      throw pasAnnulable(status);
    }

    const reglementsAnnules = await tx.extraContractPayment.updateManyAndReturn({
      where: { orderId: visee.id, status: 'EXPECTED' },
      data: { status: 'CANCELLED' },
      select: { id: true, amountCents: true },
    });
    // Sans courriel de refus : celui de l'annulation dit la nouvelle demande.
    const accord = await tx.extraContractRequest.updateMany({
      where: { userId: visee.userId, status: 'APPROVED', seasonId: req.params.id },
      data: { status: 'REJECTED', processedAt: maintenant, processedBy: req.user.id },
    });
    return { annules: reglementsAnnules, accordRetire: accord.count > 0 };
  });

  const commande = await prisma.extraContractOrder.findUnique({ where: { id: visee.id }, select: COMMANDE });

  await logAudit(req, 'CANCEL_EXTRA_CONTRACT_ORDER', 'CRITICAL', cible(commande), {
    number: commande.number,
    seasonId: commande.season.id,
    totalCents: commande.totalCents,
    cancelledPayments: annules.map(({ id, amountCents }) => ({ id, amountCents })),
    keptPayments: commande.payments
      .filter((reglement) => reglement.status !== 'CANCELLED')
      .map(({ id, amountCents, status }) => ({ id, amountCents, status })),
    requestRejected: accordRetire,
  });
  await emailService.sendExtraContractOrderCancelled(aplatir(commande));

  res.json({
    success: true,
    message: `Contrat annulé : n° ${commande.number}.`,
    data: { id: commande.id, status: commande.status, number: commande.number },
  });
});

const PAS_RENVOYABLE = {
  REOPENED: 'Ce contrat est déjà en correction',
  SAISON: 'La saison n\'est plus ouverte : ce contrat ne peut plus être corrigé en ligne',
  LIVRAISON: 'Une livraison de ce contrat est passée : il ne se renvoie plus en correction',
  POINTE: 'Un règlement de ce contrat est déjà pointé : corrigez-le d\'abord, ou annulez le contrat',
};

const pasRenvoyable = (raison) => new HttpConflictError(PAS_RENVOYABLE[raison] ?? 'Seul un contrat validé se renvoie en correction');

// Ce qui empêche le renvoi, ou null, lu avant le mot de passe ; la transaction relit le statut et les règlements.
function obstacleAuRenvoi(commande, now) {
  if (commande.status !== 'ACCEPTED') return commande.status;
  if (commande.season.status !== 'OPEN') return 'SAISON';
  if (commande.lines.some((ligne) => ligne.date.date <= now)) return 'LIVRAISON';
  if (commande.payments.some((reglement) => reglement.status !== 'EXPECTED')) return 'POINTE';
  return null;
}

const A_RENVOYER = {
  id: true,
  status: true,
  season: { select: { status: true } },
  lines: { select: { date: { select: { date: true } } } },
  payments: { select: { status: true } },
};

/* RENVOI EN CORRECTION (ADMIN), avec le mot de passe : tant que la saison est
   ouverte, qu'aucune livraison n'est passée et qu'aucun règlement n'est pointé.
   Le contrat garde son numéro et ses lignes ; ses règlements attendus disparaissent,
   la nouvelle signature les recrée. L'accord de la saison reste celui de l'équipe. */
export const reopenSeasonOrder = asyncHandler(async (req, res) => {
  const { password } = valider(ExtraContractOrderReopenSchema, req.body);

  const visee = await prisma.extraContractOrder.findFirst({
    where: { id: req.params.orderId, seasonId: req.params.id, ...COMPTE_VIVANT },
    select: { ...A_RENVOYER, user: { select: { email: true } } },
  });
  if (!visee) throw new HttpNotFoundError('Commande introuvable');
  const obstacle = obstacleAuRenvoi(visee, new Date());
  if (obstacle) throw pasRenvoyable(obstacle);

  await confirmPassword(req, password, {
    cible: cible(visee),
    details: { orderId: visee.id },
    refus: 'le contrat n\'a pas été renvoyé en correction',
    action: 'FAILED_EXTRA_CONTRACT_REOPEN_REAUTH',
  });

  // Une requête à la fois dans la transaction : l'adapter pg n'en accepte pas deux en parallèle.
  const supprimes = await prisma.$transaction(async (tx) => {
    const { count } = await tx.extraContractOrder.updateMany({
      where: { id: visee.id, status: 'ACCEPTED' },
      data: { status: 'REOPENED', reopenedAt: new Date() },
    });
    if (!count) {
      const { status } = await tx.extraContractOrder.findUnique({ where: { id: visee.id }, select: { status: true } });
      throw pasRenvoyable(status);
    }

    const reglements = await tx.extraContractPayment.findMany({
      where: { orderId: visee.id },
      select: { id: true, amountCents: true, dueDate: true, dateId: true },
    });
    // Un règlement pointé, même entre la lecture d'avant le mot de passe et ici, n'est pas effacé : tout est défait.
    const { count: effaces } = await tx.extraContractPayment.deleteMany({ where: { orderId: visee.id, status: 'EXPECTED' } });
    if (effaces !== reglements.length) throw pasRenvoyable('POINTE');

    const dates = await tx.extraContractDate.findMany({
      where: { id: { in: reglements.map((reglement) => reglement.dateId).filter(Boolean) } },
      select: { id: true, date: true },
    });
    return reglements.map(({ id, amountCents, dueDate, dateId }) => ({
      id,
      amountCents,
      dueDate: dates.find((date) => date.id === dateId)?.date ?? dueDate,
    }));
  });

  const commande = await prisma.extraContractOrder.findUnique({ where: { id: visee.id }, select: COMMANDE });

  await logAudit(req, 'REOPEN_EXTRA_CONTRACT_ORDER', 'CRITICAL', cible(commande), {
    number: commande.number,
    seasonId: commande.season.id,
    totalCents: commande.totalCents,
    paymentMethod: commande.paymentMethod,
    deletedPayments: supprimes,
  });
  await emailService.sendExtraContractOrderReopened(aplatir(commande));

  res.json({
    success: true,
    message: `Contrat renvoyé en correction : n° ${commande.number}.`,
    data: { id: commande.id, status: commande.status, number: commande.number },
  });
});

/* POINTAGE D'UN RÈGLEMENT (ADMIN). Le chèque épicerie naît attendu, comme le
   virement. Un pas en avant ne demande rien ; tout autre mouvement retire de
   l'argent ou efface un fait consigné, et redemande le mot de passe. */
const STATUTS_REGLEMENT = {
  CHEQUE: ['EXPECTED', 'RECEIVED', 'REMITTED', 'FAILED', 'RETURNED'],
  TRANSFER: ['EXPECTED', 'RECEIVED', 'FAILED', 'RETURNED'],
};

const PAS_EN_AVANT = {
  CHEQUE: { EXPECTED: 'RECEIVED', RECEIVED: 'REMITTED' },
  TRANSFER: { EXPECTED: 'RECEIVED' },
};

const STATUT_REFUSE = {
  CHEQUE: 'Un chèque est attendu, en main, remis à la ferme, rejeté ou rendu',
  TRANSFER: 'Un virement est attendu, reçu, manquant ou annulé',
};

// Les dates suivent le statut : un règlement ramené en arrière perd celles qu'il n'a plus.
const tampons = (status, reglement, now) => ({
  EXPECTED: { receivedAt: null, remittedAt: null },
  RECEIVED: { receivedAt: reglement.receivedAt ?? now, remittedAt: null },
  REMITTED: { receivedAt: reglement.receivedAt ?? now, remittedAt: reglement.remittedAt ?? now },
  FAILED: {},
  RETURNED: { remittedAt: null },
}[status]);

export const updateSeasonOrderPayment = asyncHandler(async (req, res) => {
  const { status, password } = valider(ExtraContractPaymentUpdateSchema, req.body);

  const reglement = await prisma.extraContractPayment.findFirst({
    where: {
      id: req.params.paymentId,
      orderId: req.params.orderId,
      order: { seasonId: req.params.id, ...COMPTE_VIVANT },
    },
    select: {
      id: true,
      amountCents: true,
      status: true,
      receivedAt: true,
      remittedAt: true,
      order: { select: { id: true, paymentMethod: true, user: { select: { email: true } } } },
    },
  });
  if (!reglement) throw new HttpNotFoundError('Règlement introuvable pour cette commande');

  const method = reglement.order.paymentMethod;
  if (!STATUTS_REGLEMENT[method].includes(status)) throw new HttpBadRequestError(STATUT_REFUSE[method]);
  if (status === reglement.status) {
    return res.json({ success: true, message: 'Règlement mis à jour', data: { payment: { id: reglement.id, status } } });
  }

  const marcheArriere = PAS_EN_AVANT[method][reglement.status] !== status;
  if (marcheArriere) {
    await confirmPassword(req, password, {
      cible: cible(reglement.order),
      details: { paymentId: reglement.id, from: reglement.status, to: status },
      refus: 'cette correction n\'a pas été enregistrée',
      action: 'FAILED_EXTRA_CONTRACT_PAYMENT_REAUTH',
    });
  }

  const misAJour = await prisma.extraContractPayment.update({
    where: { id: reglement.id },
    data: { status, ...tampons(status, reglement, new Date()) },
    select: { id: true, status: true },
  });

  await logAudit(req, 'UPDATE_EXTRA_CONTRACT_PAYMENT', marcheArriere ? 'CRITICAL' : 'IMPORTANT', cible(reglement.order), {
    paymentId: reglement.id,
    method,
    amountCents: reglement.amountCents,
    marcheArriere,
    before: { status: reglement.status },
    after: { status: misAJour.status },
  });

  res.json({
    success: true,
    message: marcheArriere ? 'Correction enregistrée' : 'Règlement mis à jour',
    data: { payment: misAJour },
  });
});

/* TRÉSORERIE (ADMIN) : tous les règlements des contrats, l'échéance lue comme dans
   la fiche. Un compte supprimé attend la purge : il n'y figure plus. */
export const listExtraContractPayments = asyncHandler(async (req, res) => {
  const reglements = await prisma.extraContractPayment.findMany({
    where: { order: COMPTE_VIVANT },
    select: {
      id: true,
      amountCents: true,
      status: true,
      checkNumber: true,
      receivedAt: true,
      remittedAt: true,
      dueDate: true,
      date: { select: { date: true } },
      order: {
        select: {
          id: true,
          number: true,
          status: true,
          paymentMethod: true,
          user: { select: { firstName: true, lastName: true } },
          season: { select: { id: true, label: true, chequePayee: true, contract: { select: { slug: true, label: true } } } },
        },
      },
    },
  });

  const payments = reglements
    .map(({ date, dueDate, order, ...reglement }) => ({
      ...reglement,
      method: order.paymentMethod,
      atDelivery: Boolean(date),
      dueDate: date?.date ?? dueDate,
      orderId: order.id,
      orderNumber: order.number,
      orderStatus: order.status,
      member: `${order.user.firstName} ${order.user.lastName}`,
      season: order.season,
    }))
    .sort((a, b) => a.dueDate - b.dueDate);

  res.json({ success: true, data: { payments } });
});

/* REMISE À LA FERME (ADMIN) : tous les chèques en main d'une saison d'un coup,
   comme ils quittent la pochette pour la même ferme. Une requête, une ligne au
   journal. */
export const remitSeasonCheques = asyncHandler(async (req, res) => {
  const saison = await prisma.extraContractSeason.findUnique({
    where: { id: req.params.id },
    select: { id: true, label: true },
  });
  if (!saison) throw new HttpNotFoundError('Saison introuvable');

  const remis = await prisma.extraContractPayment.updateManyAndReturn({
    // Le chèque d'un contrat annulé attend la décision de l'équipe : il ne part pas avec les autres.
    where: { status: 'RECEIVED', order: { seasonId: saison.id, paymentMethod: 'CHEQUE', status: 'ACCEPTED', ...COMPTE_VIVANT } },
    data: { status: 'REMITTED', remittedAt: new Date() },
    select: { id: true, amountCents: true },
  });
  if (!remis.length) throw new HttpConflictError('Aucun chèque en main pour cette saison');

  await logAudit(req, 'UPDATE_EXTRA_CONTRACT_PAYMENT', 'IMPORTANT', { type: 'EXTRA_CONTRACT_SEASON', id: saison.id, label: saison.label }, {
    geste: 'REMIT_TO_FARM',
    paymentIds: remis.map((reglement) => reglement.id),
    amountCents: remis.reduce((total, reglement) => total + reglement.amountCents, 0),
  });

  res.json({
    success: true,
    message: `${remis.length} ${remis.length > 1 ? 'chèques remis' : 'chèque remis'} à la ferme`,
    data: { count: remis.length },
  });
});

// CONTRAT PDF (ADMIN) : une commande acceptée de la saison.
export const downloadSeasonOrderContract = asyncHandler(async (req, res) => {
  const commande = await loadContractOrder({ id: req.params.orderId, seasonId: req.params.id, ...COMPTE_VIVANT });
  await sendExtraContractPdf(res, commande);
});

// RÉCAPITULATIF POUR LE PRODUCTEUR (ADMIN) : commandes acceptées seulement.
async function recapitulatif(req) {
  const recap = await seasonSummary(req.params.id);
  if (!recap) throw new HttpNotFoundError('Saison introuvable');
  return recap;
}

export const getSeasonSummary = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await recapitulatif(req) });
});

// Quantités additionnées, sans donnée personnelle : pas d'entrée au journal.
export const exportSeasonSummary = asyncHandler(async (req, res) => {
  const recap = await recapitulatif(req);
  const { header, rows } = summaryCsv(recap);

  sendCsv(res, `recapitulatif_${recap.season.contract.slug}_${parisIsoDay()}.csv`, toCsv(header, rows));
});
