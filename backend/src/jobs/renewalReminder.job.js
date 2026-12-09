import { prisma } from '../config/database.js';
import emailService from '../services/email.service.js';
import { safeMessage } from '../utils/safeMessage.js';
import { parisMidnight, parisYear } from '../utils/parisDate.js';

/* Les adhésions de l'année suivante ouvrent le 1er décembre, à Paris : chaque
   contrat qui finit le 31 décembre reçoit alors une proposition de continuer,
   une seule fois, sauf si la suite est déjà demandée ou signée. */
export async function checkRenewalReminders(now = new Date()) {
  const year = parisYear(now);

  if (now < parisMidnight(`${year}-12-01`)) {
    console.log('[RenewalJob] Adhésions de l\'année suivante pas encore ouvertes');
    return;
  }

  const nextYearStart = parisMidnight(`${year + 1}-01-01`);

  const subscriptions = await prisma.subscription.findMany({
    where: {
      status: { in: ['ACTIVE', 'PAUSED'] },
      endDate: { gte: parisMidnight(`${year}-12-31`), lt: nextYearStart },
      renewalReminderSentAt: null,
      user: {
        subscriptionRequests: {
          none: { status: { in: ['PENDING', 'IN_PROGRESS', 'APPROVED'] }, contractStart: { gte: nextYearStart } },
        },
        subscriptions: {
          none: { status: { in: ['PENDING', 'ACTIVE', 'PAUSED'] }, startDate: { gte: nextYearStart } },
        },
      },
    },
    include: {
      user: { select: { email: true, firstName: true, lastName: true } },
      request: { select: { paymentType: true, paymentMethod: true } },
      payments: { select: { method: true } },
    },
  });

  if (subscriptions.length === 0) {
    console.log('[RenewalJob] Aucun rappel de renouvellement à envoyer');
    return;
  }

  console.log(`[RenewalJob] Envoi de ${subscriptions.length} rappel(s) de renouvellement...`);

  let sent = 0;
  for (const sub of subscriptions) {
    /* On pose le drapeau AVANT d'envoyer. Le updateMany filtré sur
       renewalReminderSentAt: null est un compare-and-set atomique : c'est la
       base qui arbitre, donc deux instances du job ne peuvent pas envoyer le
       même rappel. Un e-mail parti ne se reprend pas — on préfère en rater un
       (échec juste après la prise) plutôt qu'en doubler un. */
    const claimed = await prisma.subscription.updateMany({
      where: { id: sub.id, renewalReminderSentAt: null },
      data: { renewalReminderSentAt: new Date() },
    });
    if (claimed.count === 0) continue;

    const result = await emailService.sendRenewalReminderEmail(sub, sub.user);
    if (result.success) {
      sent++;
    } else {
      // Échec d'envoi : on relâche le drapeau pour retenter au prochain passage.
      await prisma.subscription.update({
        where: { id: sub.id },
        data: { renewalReminderSentAt: null },
      });
      console.error(`[RenewalJob] Échec rappel ${sub.subscriptionNumber} : ${safeMessage(result.error)}`);
    }
  }

  console.log(`[RenewalJob] ${sent}/${subscriptions.length} rappels envoyés`);
}
