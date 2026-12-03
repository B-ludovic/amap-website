/* Chaque contrat est rattaché à la grille en vigueur à sa date de début, ou au
   jour de sa demande s'il en vient ; son prix en découle, et une grille
   rattachée ne peut plus disparaître. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { createSubscriptionWithNumber } from '../../src/services/subscriptionNumber.service.js';

const MARQUE = `grille-${randomUUID()}`;
const DATE_D_EFFET = new Date('2090-01-01T00:00:00Z');

let point;
let membre;
let grille;

const contrat = (startDate, pricedAt) => createSubscriptionWithNumber({
  pricedAt,
  data: {
    userId: membre.id,
    type: 'ANNUAL',
    basketSize: 'SMALL',
    pricingType: 'NORMAL',
    status: 'PENDING',
    startDate,
    endDate: new Date(startDate.getTime() + 365 * 24 * 3600 * 1000),
    paidAmount: 0,
    pickupLocationId: point.id,
  },
  include: { pricingGrid: true },
});

beforeAll(async () => {
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  membre = await prisma.user.create({
    data: {
      email: `${MARQUE}@example.invalid`,
      password: 'inutilise',
      firstName: 'Grille',
      lastName: 'Membre',
      role: 'MEMBER',
    },
  });
  grille = await prisma.pricingGrid.create({
    data: { smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: DATE_D_EFFET },
  });
});

afterAll(async () => {
  if (membre) {
    await prisma.subscription.deleteMany({ where: { userId: membre.id } });
    await prisma.user.delete({ where: { id: membre.id } });
  }
  if (grille) await prisma.pricingGrid.delete({ where: { id: grille.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Grille tarifaire d\'un contrat', () => {
  it('la grille d\'origine porte les prix des contrats déjà signés', async () => {
    const origine = await prisma.pricingGrid.findFirst({ orderBy: { effectiveFrom: 'asc' } });

    expect(origine.smallWeeklyPrice).toBe(19);
    expect(origine.largeWeeklyPrice).toBe(29.8);
  });

  it('un contrat qui commence le jour d\'effet prend la nouvelle grille et son prix', async () => {
    const abonnement = await contrat(DATE_D_EFFET);

    expect(abonnement.pricingGridId).toBe(grille.id);
    expect(abonnement.price).toBe(21 * 49);
  });

  it('un contrat qui commence la veille garde la grille précédente', async () => {
    const abonnement = await contrat(new Date('2089-12-31T23:59:59Z'));

    expect(abonnement.pricingGridId).not.toBe(grille.id);
    expect(abonnement.pricingGrid.effectiveFrom.getTime()).toBeLessThan(DATE_D_EFFET.getTime());
    expect(abonnement.price).toBe(Number((abonnement.pricingGrid.smallWeeklyPrice * 49).toFixed(2)));
  });

  it('un contrat approuvé après le jour d\'effet garde la grille du jour de sa demande', async () => {
    const abonnement = await contrat(new Date('2090-01-05T10:00:00Z'), new Date('2089-12-20T10:00:00Z'));

    expect(abonnement.pricingGridId).not.toBe(grille.id);
    expect(abonnement.pricingGrid.effectiveFrom.getTime()).toBeLessThan(DATE_D_EFFET.getTime());
    expect(abonnement.price).toBe(Number((abonnement.pricingGrid.smallWeeklyPrice * 49).toFixed(2)));
  });

  it('une grille rattachée à un contrat ne peut pas être supprimée', async () => {
    await expect(prisma.pricingGrid.delete({ where: { id: grille.id } }))
      .rejects.toMatchObject({ code: 'P2003' });
  });
});
