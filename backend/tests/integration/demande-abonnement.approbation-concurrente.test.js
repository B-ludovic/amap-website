/* Deux approbations lancées au même instant pour le même adhérent et la même
   période : une seule crée un contrat, l'autre reçoit un 409. La seconde attend
   le verrou de l'adhérent, puis voit le contrat de la première. */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { appeler } from '../helpers/expressFactice.js';

vi.mock('../../src/services/email.service.js', () => ({
  default: { sendSubscriptionConfirmation: async () => ({ success: true }) },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

const { approveAndCreateSubscription } = await import('../../src/controllers/subscription-requests.controller.js');

const MARQUE = `approbation-concurrente-${randomUUID()}`;
const DEBUT = new Date('2090-12-31T23:00:00.000Z');
const FIN = new Date('2091-12-31T22:59:59.999Z');

let membre;
let point;
let grille;

const demande = () => prisma.subscriptionRequest.create({
  data: {
    userId: membre.id,
    firstName: membre.firstName,
    lastName: membre.lastName,
    email: membre.email,
    phone: '06 00 00 00 00',
    type: 'ANNUAL',
    basketSize: 'SMALL',
    contractStart: DEBUT,
    contractEnd: FIN,
    deliveredWeeks: 49,
    pricingGridId: grille.id,
  },
});

const approuver = (id) => appeler(approveAndCreateSubscription, {
  params: { id },
  body: {},
  user: { id: 'admin-de-test' },
}, { delaiMs: 10000 });

const statuts = async (...approbations) => (await Promise.all(approbations)).map(({ statut }) => statut).sort();

// Rend la main quand une autre session attend un verrou tenu par la session `pid`.
async function attendreBlocagePar(pid) {
  const echeance = Date.now() + 5000;
  while (Date.now() < echeance) {
    const [{ n }] = await prisma.$queryRaw`
      SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
    if (n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('L\'approbation n\'a jamais attendu le verrou de l\'adhérent');
}

beforeAll(async () => {
  membre = await prisma.user.create({
    data: {
      email: `${MARQUE}@example.invalid`,
      password: 'inutilise',
      firstName: 'Course',
      lastName: 'Membre',
      role: 'MEMBER',
      emailVerified: true,
    },
  });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  grille = await prisma.pricingGrid.findFirst({ orderBy: { effectiveFrom: 'asc' } });
});

afterEach(async () => {
  await prisma.subscription.deleteMany({ where: { userId: membre.id } });
  await prisma.subscriptionRequest.deleteMany({ where: { userId: membre.id } });
});

afterAll(async () => {
  if (membre) await prisma.user.delete({ where: { id: membre.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Approbations simultanées', () => {
  /* La première approbation est jouée à la main : verrou pris, contrat inséré
     sous un numéro que la seconde ne visera pas, puis validée une fois la
     seconde bloquée. Sans verrou, la seconde ne verrait rien d'engagé et
     créerait son contrat. */
  it('la seconde attend la première et voit son contrat', async () => {
    const seconde = await demande();
    let approbation;

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${membre.id}))`;
      const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
      const grille = await tx.pricingGrid.findFirst();

      await tx.subscription.create({
        data: {
          subscriptionNumber: `PREMIERE-${MARQUE}`,
          userId: membre.id,
          type: 'ANNUAL',
          basketSize: 'SMALL',
          pricingType: 'NORMAL',
          status: 'PENDING',
          startDate: DEBUT,
          endDate: FIN,
          price: 0,
          deliveredWeeks: 49,
          pricingGridId: grille.id,
          pickupLocationId: point.id,
        },
      });

      approbation = approuver(seconde.id);
      await attendreBlocagePar(pid);
    }, { timeout: 10000 });

    const { statut, message } = await approbation;

    expect(statut).toBe(409);
    expect(message).toMatch(/^Cet utilisateur a déjà un contrat sur cette période \(n° PREMIERE-/);
    expect(await prisma.subscription.count({ where: { userId: membre.id } })).toBe(1);
  }, 15000);

  it('de deux demandes sur la même période : un seul contrat', async () => {
    const [a, b] = await Promise.all([demande(), demande()]);

    expect(await statuts(approuver(a.id), approuver(b.id))).toEqual([201, 409]);
    expect(await prisma.subscription.count({ where: { userId: membre.id } })).toBe(1);
    expect(await prisma.subscriptionRequest.count({ where: { userId: membre.id, status: 'APPROVED' } })).toBe(1);
  });

  it('de la même demande : un seul contrat, rattaché à elle', async () => {
    const seule = await demande();

    expect(await statuts(approuver(seule.id), approuver(seule.id))).toEqual([201, 409]);
    expect(await prisma.subscription.findMany({ where: { userId: membre.id }, select: { requestId: true } }))
      .toEqual([{ requestId: seule.id }]);
  });
});
