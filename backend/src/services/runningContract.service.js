import { prisma } from '../config/database.js';
import { parisIsoDay, parisMidnight } from '../utils/parisDate.js';

/* Contrats en cours : abonnements en attente, actifs ou en pause, et commandes de
   contrat annexe validées ou en correction dont une livraison reste à venir,
   aujourd'hui compris. */
export async function runningContracts(userId, now = new Date()) {
  const debutDuJour = parisMidnight(parisIsoDay(now));
  const [abonnements, commandes] = await Promise.all([
    prisma.subscription.count({
      where: { userId, status: { in: ['PENDING', 'ACTIVE', 'PAUSED'] } },
    }),
    prisma.extraContractOrder.count({
      where: { userId, status: { in: ['ACCEPTED', 'REOPENED'] }, lines: { some: { date: { date: { gte: debutDuJour } } } } },
    }),
  ]);

  return { abonnements, commandes };
}
