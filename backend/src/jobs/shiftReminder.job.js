import { prisma } from '../config/database.js';
import emailService from '../services/email.service.js';
import { adressesSupprimees, normaliserAdresse } from '../services/emailSuppression.service.js';
import { parisHour, parisIsoDay, parisMidnight } from '../utils/parisDate.js';
import { safeMessage } from '../utils/safeMessage.js';

/* Rappel au bénévole trois jours avant sa permanence : il peut encore se
   désister en ligne, et l'équipe a le temps de le remplacer. Un passage manqué
   se rattrape jusqu'à la veille. */

const LEAD_DAYS = 3;
const SEND_HOUR = 9;

const minuitDecale = (jour, decalage) => {
  const [annee, mois, date] = jour.split('-').map(Number);
  return parisMidnight(new Date(Date.UTC(annee, mois - 1, date + decalage)).toISOString().slice(0, 10));
};

// Une confirmation partie depuis l'ouverture du rappel en tient lieu.
async function confirmationsRecentes(inscriptions, aujourdhui) {
  const lignes = await prisma.emailLog.findMany({
    where: {
      kind: 'SHIFT_CONFIRMATION',
      status: 'SENT',
      ref: { in: [...new Set(inscriptions.map(({ shiftId }) => shiftId))] },
      sentAt: { gte: minuitDecale(aujourdhui, 1 - LEAD_DAYS) },
    },
    select: { ref: true, to: true, sentAt: true },
  });

  return ({ shift, user }) => {
    const ouverture = minuitDecale(parisIsoDay(shift.distributionDate), -LEAD_DAYS);
    return lignes.some((ligne) => ligne.ref === shift.id && ligne.to === user.email && ligne.sentAt >= ouverture);
  };
}

export async function checkShiftReminders(now = new Date()) {
  if (parisHour(now) < SEND_HOUR) return;

  const aujourdhui = parisIsoDay(now);
  const inscriptions = await prisma.shiftVolunteer.findMany({
    where: {
      status: 'CONFIRMED',
      reminderSentAt: null,
      user: { deletedAt: null },
      shift: { distributionDate: { gte: minuitDecale(aujourdhui, 1), lt: minuitDecale(aujourdhui, LEAD_DAYS + 1) } },
    },
    include: { shift: true, user: { select: { email: true, firstName: true } } },
    orderBy: [{ shift: { distributionDate: 'asc' } }, { id: 'asc' }],
  });

  if (inscriptions.length === 0) return;

  const [ecartees, vientDEtreConfirmee] = await Promise.all([
    adressesSupprimees(inscriptions.map(({ user }) => user.email)),
    confirmationsRecentes(inscriptions, aujourdhui),
  ]);

  let envoyes = 0;
  let echecs = 0;
  for (const inscription of inscriptions) {
    const { id, shift, user } = inscription;
    if (ecartees.has(normaliserAdresse(user.email)) || vientDEtreConfirmee(inscription)) continue;

    /* Drapeau posé avant l'envoi : deux passages n'écrivent pas deux fois. Le
       filtre relit l'inscription, qu'un admin a pu retirer ou déplacer entre-temps. */
    const pris = await prisma.shiftVolunteer.updateMany({
      where: { id, status: 'CONFIRMED', reminderSentAt: null, shift: { distributionDate: shift.distributionDate } },
      data: { reminderSentAt: now },
    });
    if (pris.count === 0) continue;

    const envoi = await emailService.sendShiftReminder(shift, user, { volunteerId: id });

    if (envoi.success) {
      envoyes++;
    } else {
      // Relâché pour le passage suivant ; updateMany, car la ligne a pu disparaître.
      echecs++;
      await prisma.shiftVolunteer.updateMany({ where: { id }, data: { reminderSentAt: null } });
      console.error(`[ShiftReminderJob] Échec du rappel de permanence ${shift.id} : ${safeMessage(envoi.error)}`);
    }
  }

  if (envoyes + echecs > 0) {
    console.log(`[ShiftReminderJob] ${envoyes}/${envoyes + echecs} rappels de permanence envoyés`);
  }
}
