import { prisma } from '../config/database.js';

/* Le tarif solidaire, attribué à l'approbation du contrat légumes, est le seul
   signal en base d'un accompagnement par le Secours Catholique. */
const contratSolidaire = (now) => ({
  pricingType: 'SOLIDARITY',
  status: { in: ['ACTIVE', 'PAUSED', 'PENDING'] },
  endDate: { gt: now },
});

export async function needsContact(userId, now) {
  const contrat = await prisma.subscription.findFirst({
    where: { userId, ...contratSolidaire(now) },
    select: { id: true },
  });

  return contrat !== null;
}

// La même règle pour une liste d'adhérents, en une requête.
export async function usersNeedingContact(userIds, now) {
  if (userIds.length === 0) return new Set();

  const contrats = await prisma.subscription.findMany({
    where: { userId: { in: userIds }, ...contratSolidaire(now) },
    select: { userId: true },
  });

  return new Set(contrats.map((contrat) => contrat.userId));
}
