/* Le rappel de renouvellement part à partir du 1er décembre, à Paris, à chaque
   contrat actif ou en pause qui finit le 31 décembre, sauf à qui a déjà demandé
   ou signé l'année suivante. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';

const { envois } = vi.hoisted(() => ({ envois: [] }));

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendRenewalReminderEmail: async (subscription, user) => {
      envois.push({ email: user.email, paymentType: subscription.request?.paymentType ?? null });
      return { success: true };
    },
  },
}));

const { checkRenewalReminders } = await import('../../src/jobs/renewalReminder.job.js');

const MARQUE = `rappel-${randomUUID()}`;
const DEBUT_2095 = new Date('2094-12-31T23:00:00.000Z');
const FIN_2095 = new Date('2095-12-31T22:59:59.999Z');
const DEBUT_2096 = new Date('2095-12-31T23:00:00.000Z');
const FIN_2096 = new Date('2096-12-31T22:59:59.999Z');
const LE_10_DECEMBRE = new Date('2095-12-10T10:00:00Z');

let point;
let grille;
let rang = 0;

const adherent = async () => {
  rang += 1;
  return prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Rappel',
      lastName: `Adherent${rang}`,
      role: 'MEMBER',
      emailVerified: true,
    },
  });
};

const contrat = (user, { status = 'ACTIVE', type = 'ANNUAL', debut = DEBUT_2095, fin = FIN_2095, requestId } = {}) => {
  rang += 1;
  return prisma.subscription.create({
    data: {
      subscriptionNumber: `${MARQUE}-${rang}`,
      userId: user.id,
      requestId,
      type,
      basketSize: 'SMALL',
      pricingType: 'NORMAL',
      status,
      startDate: debut,
      endDate: fin,
      price: 0,
      deliveredWeeks: 49,
      pricingGridId: grille.id,
      pickupLocationId: point.id,
    },
  });
};

const demande = (user, { status, debut = DEBUT_2096, fin = FIN_2096, paymentType = '1' }) => prisma.subscriptionRequest.create({
  data: {
    userId: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: '06 00 00 00 00',
    type: 'ANNUAL',
    basketSize: 'SMALL',
    paymentType,
    contractStart: debut,
    contractEnd: fin,
    deliveredWeeks: 49,
    pricingGridId: grille.id,
    status,
  },
});

const rappelles = () => envois.filter(({ email }) => email.startsWith(MARQUE)).map(({ email }) => email);

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  grille = await prisma.pricingGrid.findFirst();
});

beforeEach(() => {
  envois.length = 0;
});

afterAll(async () => {
  const users = { email: { startsWith: MARQUE } };
  await prisma.subscription.deleteMany({ where: { user: users } });
  await prisma.subscriptionRequest.deleteMany({ where: { user: users } });
  await prisma.user.deleteMany({ where: users });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Qui reçoit la proposition de continuer', () => {
  it('un annuel actif, avec la modalité de la demande qui l\'a créé, et une seule fois', async () => {
    const camille = await adherent();
    const approuvee = await demande(camille, { status: 'APPROVED', debut: DEBUT_2095, fin: FIN_2095, paymentType: '2' });
    await contrat(camille, { requestId: approuvee.id });

    await checkRenewalReminders(LE_10_DECEMBRE);
    await checkRenewalReminders(LE_10_DECEMBRE);

    expect(envois.filter(({ email }) => email === camille.email)).toEqual([{ email: camille.email, paymentType: '2' }]);
  });

  it('une Découverte en pause, sans demande d\'origine', async () => {
    const leo = await adherent();
    await contrat(leo, { status: 'PAUSED', type: 'DISCOVERY', debut: new Date('2095-09-30T22:00:00.000Z') });

    await checkRenewalReminders(LE_10_DECEMBRE);

    expect(envois.filter(({ email }) => email === leo.email)).toEqual([{ email: leo.email, paymentType: null }]);
  });

  it.each([
    ['dont la demande pour l\'an prochain a été refusée', (user) => demande(user, { status: 'REJECTED' })],
    ['dont le contrat de l\'an prochain, saisi par l\'admin, a été annulé',(user) => contrat(user, { status: 'CANCELLED', debut: DEBUT_2096, fin: FIN_2096 })],
  ])('l\'adhérent %s', async (_cas, poser) => {
    const user = await adherent();
    await contrat(user);
    await poser(user);

    await checkRenewalReminders(LE_10_DECEMBRE);

    expect(rappelles()).toContain(user.email);
  });
});

describe('Qui ne la reçoit pas', () => {
  it.each([
    ['a une demande en attente pour l\'an prochain', (user) => demande(user, { status: 'PENDING' })],
    ['a une demande en liste d\'attente pour l\'an prochain', (user) => demande(user, { status: 'IN_PROGRESS' })],
    ['a un contrat de l\'an prochain en attente de règlement', (user) => contrat(user, { status: 'PENDING', debut: DEBUT_2096, fin: FIN_2096 })],
    ['a un contrat de l\'an prochain déjà réglé', (user) => contrat(user, { debut: DEBUT_2096, fin: FIN_2096 })],
  ])('l\'adhérent qui %s', async (_cas, poser) => {
    const user = await adherent();
    await contrat(user);
    await poser(user);

    await checkRenewalReminders(LE_10_DECEMBRE);

    expect(rappelles()).not.toContain(user.email);
  });

  it.each([
    ['un contrat qui ne finit pas le 31 décembre', { fin: new Date('2095-11-30T22:59:59.999Z') }],
    ['un contrat jamais réglé', { status: 'PENDING' }],
  ])('%s', async (_cas, options) => {
    const user = await adherent();
    await contrat(user, options);

    await checkRenewalReminders(LE_10_DECEMBRE);

    expect(rappelles()).not.toContain(user.email);
  });
});

describe('Ouverture le 1er décembre, à Paris', () => {
  it('rien le 30 novembre à 23 h 30, le rappel à 0 h 30 le 1er décembre', async () => {
    const user = await adherent();
    await contrat(user);

    await checkRenewalReminders(new Date('2095-11-30T22:30:00Z'));
    expect(rappelles()).not.toContain(user.email);

    await checkRenewalReminders(new Date('2095-11-30T23:30:00Z'));
    expect(rappelles()).toContain(user.email);
  });
});
