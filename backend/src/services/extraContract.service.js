import { prisma } from '../config/database.js';

/* Le tarif solidaire, attribué à l'approbation du contrat légumes, est le seul
   signal en base d'un accompagnement par le Secours Catholique. */
export async function needsContact(userId, now) {
  const contrat = await prisma.subscription.findFirst({
    where: {
      userId,
      pricingType: 'SOLIDARITY',
      status: { in: ['ACTIVE', 'PAUSED', 'PENDING'] },
      endDate: { gt: now },
    },
    select: { id: true },
  });

  return contrat !== null;
}
