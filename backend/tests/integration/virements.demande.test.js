/* Virements demandés par l'adhérent, par les vrais routeurs contre la base de
   test : la demande porte le moyen jusqu'au courriel, au contrat PDF et à la
   fiche de l'équipe ; l'échéancier enregistré l'emporte ensuite ; chaque
   virement attendu reçoit son avis, même unique. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';

const { courriels, imprimes } = vi.hoisted(() => ({
  courriels: {
    confirmation: vi.fn(async () => ({ success: true })),
    avis: vi.fn(async () => ({ success: true })),
    avisVirement: vi.fn(async () => ({ success: true })),
  },
  imprimes: [],
}));
vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendSubscriptionConfirmation: courriels.confirmation,
    sendChequeDepositNotice: courriels.avis,
    sendTransferDueNotice: courriels.avisVirement,
  },
}));

// Vraie préparation des données du PDF, sans lancer Chromium.
vi.mock('../../src/services/contract.service.js', async (importOriginal) => {
  const { default: vrai } = await importOriginal();
  return {
    default: {
      async generateContract(subscription, user, paymentType, method) {
        imprimes.push({ paymentType, method, ...vrai.prepareContractData(subscription, user, paymentType, method) });
        return Buffer.from('%PDF-factice');
      },
    },
  };
});

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;
const subscriptionsRoutes = (await import('../../src/routes/subscriptions.routes.js')).default;
const subscriptionRequestsRoutes = (await import('../../src/routes/subscription-requests.routes.js')).default;
const { createSubscriptionWithNumber } = await import('../../src/services/subscriptionNumber.service.js');
const { checkChequeReminders } = await import('../../src/jobs/chequeReminder.job.js');

const MARQUE = `virements-demande-${randomUUID()}`;
const MDP = 'Virements-Demande-2026!';
const JOUR = 24 * 60 * 60 * 1000;
const DEBUT = new Date('2094-01-01T12:00:00Z');
const FIN = new Date('2094-12-31T12:00:00Z');
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let cookieAdmin;
let admin;
let membre;
let point;
let grille;
let demande;
let contrat;

const appel = async (methode, chemin, corps) => {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { cookie: cookieAdmin, ...(corps && { 'content-type': 'application/json' }) },
    ...(corps && { body: JSON.stringify(corps) }),
  });
  const type = res.headers.get('content-type') ?? '';
  return { statut: res.status, corps: type.includes('json') ? await res.json() : null };
};

const imprimer = async (chemin) => {
  imprimes.length = 0;
  const { statut } = await appel('GET', chemin);
  expect(statut).toBe(200);
  const { paymentType, method, isPayment1, isPayment2, isPayment4 } = imprimes[0];
  return { paymentType, method, cases: [isPayment1, isPayment2, isPayment4] };
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  admin = await prisma.user.create({
    data: {
      email: `${MARQUE}-admin@example.invalid`,
      password: await bcrypt.hash(MDP, 4),
      firstName: 'Virements',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  membre = await prisma.user.create({
    data: {
      email: `${MARQUE}@example.invalid`,
      password: 'inutilise',
      firstName: 'Virements',
      lastName: 'Membre',
      role: 'MEMBER',
      emailVerified: true,
    },
  });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001', isActive: true },
  });
  grille = await prisma.pricingGrid.create({
    data: { smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2094-01-01T00:00:00Z') },
  });
  demande = await prisma.subscriptionRequest.create({
    data: {
      userId: membre.id,
      firstName: membre.firstName,
      lastName: membre.lastName,
      email: membre.email,
      phone: '06 00 00 00 00',
      type: 'ANNUAL',
      basketSize: 'SMALL',
      paymentType: '4',
      paymentMethod: 'TRANSFER',
      contractStart: DEBUT,
      contractEnd: FIN,
      deliveredWeeks: 49,
      pricingGridId: grille.id,
    },
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/subscriptions', subscriptionsRoutes);
  app.use('/api/subscription-requests', subscriptionRequestsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: MDP }),
  });
  cookieAdmin = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  if (!cookieAdmin) throw new Error(`Connexion de l'admin impossible (${res.status})`);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  await prisma.payment.deleteMany({ where: { subscription: { user: comptes } } });
  await prisma.subscription.deleteMany({ where: { user: comptes } });
  await prisma.subscriptionRequest.deleteMany({ where: { user: comptes } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: comptes });
  if (grille) await prisma.pricingGrid.delete({ where: { id: grille.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Une demande réglée par virements', () => {
  it('l\'approbation annonce les virements demandés', async () => {
    courriels.confirmation.mockClear();

    const { statut, corps } = await appel('POST', `/subscription-requests/${demande.id}/approve`, {});
    expect(statut).toBe(201);
    contrat = corps.data.subscription;

    expect(courriels.confirmation).toHaveBeenCalledTimes(1);
    expect(courriels.confirmation.mock.calls[0][2]).toEqual({ paymentType: '4', paymentMethod: 'TRANSFER' });
  });

  it('la fiche de l\'équipe montre le règlement demandé', async () => {
    const { corps } = await appel('GET', `/subscriptions/${contrat.id}`);

    expect(corps.data.request).toEqual({ paymentType: '4', paymentMethod: 'TRANSFER' });
  });

  it.each([
    ['depuis la demande', () => `/subscription-requests/${demande.id}/contract`],
    ['depuis le contrat', () => `/subscriptions/${contrat.id}/contract`],
  ])('le contrat PDF %s ne coche aucune case de chèque', async (_route, chemin) => {
    expect(await imprimer(chemin())).toEqual({ paymentType: '4', method: 'TRANSFER', cases: [false, false, false] });
  });

  it.each([
    ['depuis la demande', () => `/subscription-requests/${demande.id}/contract`],
    ['depuis le contrat', () => `/subscriptions/${contrat.id}/contract`],
  ])('le contrat PDF %s suit les chèques enregistrés à la place', async (_route, chemin) => {
    if (!(await prisma.payment.count({ where: { subscriptionId: contrat.id } }))) {
      const { statut } = await appel('POST', `/subscriptions/${contrat.id}/cheques`, { paymentType: '2' });
      expect(statut).toBe(201);
    }

    expect(await imprimer(chemin())).toEqual({ paymentType: '2', method: 'CHEQUE', cases: [false, true, false] });
  });
});

describe('L\'avis de virement', () => {
  it('part pour un virement unique attendu, pas pour un virement reçu', async () => {
    const actif = await createSubscriptionWithNumber({
      data: {
        userId: membre.id,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        status: 'ACTIVE',
        startDate: new Date(Date.now() - 20 * JOUR),
        endDate: new Date(Date.now() + 300 * JOUR),
        deliveredWeeks: 49,
        paidAmount: 0,
        pickupLocationId: point.id,
      },
      grid: grille,
    });
    const attendu = await prisma.payment.create({
      data: { subscriptionId: actif.id, method: 'TRANSFER', status: 'EXPECTED', amount: 931, dueDate: new Date(Date.now() + 10 * JOUR) },
    });
    const autre = await createSubscriptionWithNumber({
      data: {
        userId: membre.id,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        status: 'ACTIVE',
        startDate: new Date(Date.now() + 400 * JOUR),
        endDate: new Date(Date.now() + 700 * JOUR),
        deliveredWeeks: 49,
        paidAmount: 0,
        pickupLocationId: point.id,
      },
      grid: grille,
    });
    const recu = await prisma.payment.create({
      data: {
        subscriptionId: autre.id, method: 'TRANSFER', status: 'RECEIVED', amount: 931,
        receivedAt: new Date(), dueDate: new Date(Date.now() + 10 * JOUR),
      },
    });
    courriels.avisVirement.mockClear();
    courriels.avis.mockClear();

    await checkChequeReminders();

    const envois = courriels.avisVirement.mock.calls.map(([arg]) => arg);
    expect(envois.filter((arg) => arg.payment.id === attendu.id).map(({ rang, total }) => [rang, total])).toEqual([[1, 1]]);
    expect(envois.map((arg) => arg.payment.id)).not.toContain(recu.id);
    expect(courriels.avis.mock.calls.map(([arg]) => arg.payment.id)).not.toContain(attendu.id);
    expect((await prisma.payment.findUnique({ where: { id: attendu.id } })).reminderSentAt).not.toBeNull();
    expect((await prisma.payment.findUnique({ where: { id: recu.id } })).reminderSentAt).toBeNull();
  });
});
