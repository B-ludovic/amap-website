import { prisma } from '../config/database.js';
import emailService from '../services/email.service.js';
import { safeMessage } from '../utils/safeMessage.js';
import { parisIsoDay, parisMidnight } from '../utils/parisDate.js';

/* Avis à l'adhérent d'un contrat, trente jours avant chaque livraison commandée
   et avant son 2e règlement, qui tombe hors livraison. */

const LEAD_DAYS = 30;

const joursApres = (date, jours) => {
  const resultat = new Date(date);
  resultat.setDate(resultat.getDate() + jours);
  return resultat;
};

// Moins de 30 jours entre la signature et l'échéance : le courriel de la signature en tient lieu.
const annonceeParLAcceptation = (order, echeance) =>
  Boolean(order.processedAt) && echeance < joursApres(order.processedAt, LEAD_DAYS);

const COMMANDE_SUIVIE = {
  status: 'ACCEPTED',
  user: { deletedAt: null },
};

const ENTETE = {
  id: true,
  number: true,
  paymentMethod: true,
  processedAt: true,
  user: { select: { email: true, firstName: true } },
  season: { select: { label: true, chequePayee: true, contract: { select: { label: true } } } },
};

const LIGNE = {
  dateId: true,
  quantity: true,
  unitPriceCents: true,
  product: { select: { family: true, label: true } },
  date: { select: { date: true } },
};

const REGLEMENTS = { select: { id: true, dateId: true, dueDate: true, amountCents: true, status: true } };

const enLigneDAvis = (ligne) => ({
  family: ligne.product.family,
  label: ligne.product.label,
  quantity: ligne.quantity,
  unitPriceCents: ligne.unitPriceCents,
});

// Le 1er règlement tombe à sa livraison ; le 2e ne s'annonce qu'avec lui.
const reglementsDe = (order, dateId) => {
  const premier = order.payments.find((payment) => payment.dateId === dateId) ?? null;
  const second = premier ? order.payments.find((payment) => payment.dueDate) ?? null : null;
  return { premier, second };
};

const estUnDoublon = (error) => error?.code === 'P2002';

async function remindDeliveries(now) {
  const horizon = joursApres(now, LEAD_DAYS);
  // Borne basse : une livraison passée ne s'annonce plus, un passage manqué se rattrape avant.
  const fenetre = { gte: now, lte: horizon };

  const orders = await prisma.extraContractOrder.findMany({
    where: { ...COMMANDE_SUIVIE, lines: { some: { date: { date: fenetre } } } },
    select: {
      ...ENTETE,
      lines: {
        where: { date: { date: fenetre } },
        select: LIGNE,
        orderBy: [{ date: { date: 'asc' } }, { product: { position: 'asc' } }],
      },
      payments: REGLEMENTS,
      reminders: { select: { dateId: true } },
    },
  });

  let envoyes = 0;
  let echecs = 0;
  for (const order of orders) {
    const dejaAnnoncees = new Set(order.reminders.map((reminder) => reminder.dateId));
    const livraisons = new Map();
    for (const ligne of order.lines) {
      if (dejaAnnoncees.has(ligne.dateId)) continue;
      if (!livraisons.has(ligne.dateId)) livraisons.set(ligne.dateId, { date: ligne.date.date, lignes: [] });
      livraisons.get(ligne.dateId).lignes.push(enLigneDAvis(ligne));
    }

    for (const [dateId, { date, lignes }] of livraisons) {
      if (annonceeParLAcceptation(order, date)) continue;

      // La ligne posée AVANT l'envoi arbitre deux passages croisés : l'unicité refuse le second.
      let reminder;
      try {
        reminder = await prisma.extraContractDeliveryReminder.create({
          data: { orderId: order.id, dateId, sentAt: now },
        });
      } catch (error) {
        if (estUnDoublon(error)) continue;
        throw error;
      }

      const result = await emailService.sendExtraContractDeliveryNotice({
        order,
        date,
        lignes,
        ...reglementsDe(order, dateId),
        ref: reminder.id,
      });

      if (result.success) {
        envoyes++;
      } else {
        // Échec d'envoi : la ligne s'efface pour retenter demain.
        echecs++;
        await prisma.extraContractDeliveryReminder.delete({ where: { id: reminder.id } });
        console.error(`[RappelsEpicerie] Échec avis de livraison ${order.number} : ${safeMessage(result.error)}`);
      }
    }
  }

  if (envoyes + echecs > 0) {
    console.log(`[RappelsEpicerie] ${envoyes}/${envoyes + echecs} avis de livraison envoyés`);
  }
}

// Un contrat en correction est prévenu aussi : il garde ses lignes, sans règlement.
const COMMANDE_A_PREVENIR = { status: { in: ['ACCEPTED', 'REOPENED'] }, user: { deletedAt: null } };

/* Livraison déplacée par l'équipe : chaque contrat qui y porte des produits reçoit
   aussitôt la nouvelle date. À moins de 30 jours, ce courriel tient lieu d'avis ;
   au-delà, l'avis repartira 30 jours avant la nouvelle date. */
export async function announceMovedDelivery({ dateId, from, to, now = new Date() }) {
  const bilan = { envoyes: 0, echecs: 0 };
  if (to < parisMidnight(parisIsoDay(now))) return bilan;

  const orders = await prisma.extraContractOrder.findMany({
    where: { ...COMMANDE_A_PREVENIR, lines: { some: { dateId } } },
    select: {
      ...ENTETE,
      lines: { where: { dateId }, select: LIGNE, orderBy: { product: { position: 'asc' } } },
      payments: REGLEMENTS,
    },
  });
  const tientLieuDAvis = to <= joursApres(now, LEAD_DAYS);

  for (const order of orders) {
    const garde = { orderId: order.id, dateId };
    let ref = order.id;
    if (tientLieuDAvis) {
      ({ id: ref } = await prisma.extraContractDeliveryReminder.upsert({
        where: { orderId_dateId: garde },
        create: { ...garde, sentAt: now },
        update: { sentAt: now },
      }));
    } else {
      await prisma.extraContractDeliveryReminder.deleteMany({ where: garde });
    }

    const result = await emailService.sendExtraContractDeliveryNotice({
      order,
      date: to,
      ancienneDate: from,
      lignes: order.lines.map(enLigneDAvis),
      ...reglementsDe(order, dateId),
      ref,
    });

    if (result.success) {
      bilan.envoyes++;
    } else {
      bilan.echecs++;
      // L'avis habituel prendra le relais au prochain passage.
      if (tientLieuDAvis) await prisma.extraContractDeliveryReminder.deleteMany({ where: garde });
      console.error(`[RappelsEpicerie] Échec avis de déplacement ${order.number} : ${safeMessage(result.error)}`);
    }
  }

  return bilan;
}

// Un virement reçu n'appelle plus d'avis ; un chèque pas encore remis n'a rien à encaisser.
const REGLEMENT_A_ANNONCER = [
  { order: { paymentMethod: 'CHEQUE' }, status: { in: ['RECEIVED', 'REMITTED'] } },
  { order: { paymentMethod: 'TRANSFER' }, status: 'EXPECTED' },
];

async function remindSecondPayments(now) {
  const horizon = joursApres(now, LEAD_DAYS);

  const payments = await prisma.extraContractPayment.findMany({
    where: {
      dateId: null,
      dueDate: { gte: now, lte: horizon },
      reminderSentAt: null,
      order: COMMANDE_SUIVIE,
      OR: REGLEMENT_A_ANNONCER,
    },
    select: { id: true, dueDate: true, amountCents: true, order: { select: ENTETE } },
  });

  let envoyes = 0;
  let echecs = 0;
  for (const payment of payments) {
    if (annonceeParLAcceptation(payment.order, payment.dueDate)) continue;

    // Compare-and-set arbitré par la base, comme les avis des légumes.
    const claimed = await prisma.extraContractPayment.updateMany({
      where: { id: payment.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    });
    if (claimed.count === 0) continue;

    const result = await emailService.sendExtraContractPaymentNotice({ order: payment.order, payment });

    if (result.success) {
      envoyes++;
    } else {
      echecs++;
      await prisma.extraContractPayment.update({
        where: { id: payment.id },
        data: { reminderSentAt: null },
      });
      console.error(`[RappelsEpicerie] Échec avis de règlement ${payment.order.number} : ${safeMessage(result.error)}`);
    }
  }

  if (envoyes + echecs > 0) {
    console.log(`[RappelsEpicerie] ${envoyes}/${envoyes + echecs} avis de règlement envoyés`);
  }
}

export async function checkExtraContractReminders(now = new Date()) {
  await remindDeliveries(now);
  await remindSecondPayments(now);
}
