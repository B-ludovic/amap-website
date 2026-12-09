import { prisma } from '../config/database.js';
import emailService from '../services/email.service.js';
import { safeMessage } from '../utils/safeMessage.js';

/* Avis à l'adhérent, trente jours avant le mois où la ferme encaisse un de ses
   chèques : de quoi approvisionner son compte. */

const MEMBER_LEAD_DAYS = 30;

const joursApres = (date, jours) => {
  const resultat = new Date(date);
  resultat.setDate(resultat.getDate() + jours);
  return resultat;
};

/* ── Rappel à l'adhérent ─────────────────────────────────────────────────── */

async function remindMembers(now) {
  const horizon = joursApres(now, MEMBER_LEAD_DAYS);

  const payments = await prisma.payment.findMany({
    where: {
      method: 'CHEQUE',
      status: { in: ['RECEIVED', 'REMITTED'] },
      /* Borne basse volontaire : une échéance déjà passée ne donne pas lieu à
         un avis. « Votre chèque sera encaissé en juin » envoyé le 15 juin ne
         prévient de rien, il inquiète. */
      dueDate: { gte: now, lte: horizon },
      reminderSentAt: null,
      subscription: { status: { in: ['ACTIVE', 'PAUSED'] } },
    },
    include: {
      subscription: {
        select: {
          id: true,
          subscriptionNumber: true,
          user: { select: { email: true, firstName: true } },
          // Toute la remise, pour situer ce chèque : « le 3e sur 4 ».
          payments: { select: { id: true }, orderBy: { dueDate: 'asc' } },
        },
      },
    },
  });

  let envoyes = 0;
  let echecs = 0;
  for (const payment of payments) {
    const { subscription } = payment;
    const total = subscription.payments.length;

    /* Chèque unique : son échéance tombe au mois de démarrage, donc ce rappel
       partirait à peu près le jour de la signature, quand l'adhérent vient
       justement de le remettre. On se tait. */
    if (total <= 1) continue;

    /* Le drapeau est posé AVANT l'envoi. Le updateMany filtré sur
       reminderSentAt: null est un compare-and-set arbitré par la base : deux
       instances du job ne peuvent pas envoyer le même avis. Un email parti ne
       se reprend pas, on préfère en rater un qu'en doubler un. */
    const claimed = await prisma.payment.updateMany({
      where: { id: payment.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    });
    if (claimed.count === 0) continue;

    const result = await emailService.sendChequeDepositNotice({
      payment,
      subscription,
      user: subscription.user,
      rang: subscription.payments.findIndex((p) => p.id === payment.id) + 1,
      total,
    });

    if (result.success) {
      envoyes++;
    } else {
      // Échec d'envoi : on relâche le drapeau pour retenter demain.
      echecs++;
      await prisma.payment.update({
        where: { id: payment.id },
        data: { reminderSentAt: null },
      });
      console.error(`[ChequeJob] Échec avis ${subscription.subscriptionNumber} : ${safeMessage(result.error)}`);
    }
  }

  /* On ne compte pas les contrats à chèque unique dans le total affiché : ils
     repassent dans la requête tous les jours — rien ne les en sort, puisque
     poser reminderSentAt sur un avis qu'on a choisi de ne pas envoyer serait
     écrire un mensonge en base. Les inclure ferait afficher « 0/1 envoyés »
     chaque matin, ce qui se lit comme une panne. */
  if (envoyes + echecs > 0) {
    console.log(`[ChequeJob] ${envoyes}/${envoyes + echecs} avis d'encaissement envoyés`);
  }
}

export async function checkChequeReminders() {
  const now = new Date();
  await remindMembers(now);
}
