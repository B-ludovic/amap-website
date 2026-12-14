import { prisma } from '../config/database.js';
import emailService from '../services/email.service.js';
import { safeMessage } from '../utils/safeMessage.js';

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
        select: {
          dateId: true,
          quantity: true,
          unitPriceCents: true,
          product: { select: { family: true, label: true } },
          date: { select: { date: true } },
        },
        orderBy: [{ date: { date: 'asc' } }, { product: { position: 'asc' } }],
      },
      payments: { select: { id: true, dateId: true, dueDate: true, amountCents: true, status: true } },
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
      livraisons.get(ligne.dateId).lignes.push({
        family: ligne.product.family,
        label: ligne.product.label,
        quantity: ligne.quantity,
        unitPriceCents: ligne.unitPriceCents,
      });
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

      const premier = order.payments.find((payment) => payment.dateId === dateId) ?? null;
      const second = premier ? order.payments.find((payment) => payment.dueDate) ?? null : null;

      const result = await emailService.sendExtraContractDeliveryNotice({
        order,
        date,
        lignes,
        premier,
        second,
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
