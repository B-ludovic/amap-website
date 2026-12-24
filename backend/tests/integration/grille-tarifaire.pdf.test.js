/* Les deux routes du contrat PDF chargent la grille du contrat : le PDF
   imprime les prix signés, et non une TypeError faute de grille. Après un
   renouvellement, chacune imprime le contrat de sa demande et sa modalité.
   Le fichier porte le seul numéro du contrat, quel que soit le nom de famille. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import subscriptionsRoutes from '../../src/routes/subscriptions.routes.js';
import subscriptionRequestsRoutes from '../../src/routes/subscription-requests.routes.js';
import { createSubscriptionWithNumber } from '../../src/services/subscriptionNumber.service.js';

const { imprimes } = vi.hoisted(() => ({ imprimes: [] }));

// Vraie préparation des données du PDF, sans lancer Chromium.
vi.mock('../../src/services/contract.service.js', async (importOriginal) => {
  const { default: vrai } = await importOriginal();
  return {
    default: {
      prepareContractData: vrai.prepareContractData.bind(vrai),
      async generateContract(subscription, user, paymentType, method, { compte, signal } = {}) {
        imprimes.push({ ...vrai.prepareContractData(subscription, user, paymentType), compte, signal });
        return Buffer.from('%PDF-factice');
      },
    },
  };
});

const MARQUE = `grille-pdf-${randomUUID()}`;
const MDP_ADMIN = 'Grille-Pdf-2026!';
const DATE_D_EFFET = new Date('2092-01-01T00:00:00Z');

let serveur;
let base;
let cookieAdmin;
let admin;
let membre;
let point;
let grille;
let abonnement;
let demande;
let renouvellement;
let demandeRenouvellement;

const telecharger = async (chemin) => {
  imprimes.length = 0;
  const res = await fetch(`${base}${chemin}`, { headers: { cookie: cookieAdmin } });
  return {
    statut: res.status,
    type: res.headers.get('content-type'),
    disposition: res.headers.get('content-disposition'),
    imprime: imprimes[0],
  };
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  admin = await prisma.user.create({
    data: {
      email: `${MARQUE}-admin@example.invalid`,
      password: await bcrypt.hash(MDP_ADMIN, 4),
      firstName: 'Grille',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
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
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  grille = await prisma.pricingGrid.create({
    data: { smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: DATE_D_EFFET },
  });
  const demandeEtContrat = async (paymentType, startDate, endDate) => {
    const approuvee = await prisma.subscriptionRequest.create({
      data: {
        userId: membre.id,
        firstName: membre.firstName,
        lastName: membre.lastName,
        email: membre.email,
        phone: '06 00 00 00 00',
        type: 'ANNUAL',
        basketSize: 'SMALL',
        paymentType,
        contractStart: startDate,
        contractEnd: endDate,
        deliveredWeeks: 49,
        pricingGridId: grille.id,
        status: 'APPROVED',
      },
    });
    const contrat = await createSubscriptionWithNumber({
      data: {
        userId: membre.id,
        requestId: approuvee.id,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        status: 'PENDING',
        startDate,
        endDate,
        paidAmount: 0,
        pickupLocationId: point.id,
      },
    });
    return [approuvee, contrat];
  };

  [demande, abonnement] = await demandeEtContrat('4', DATE_D_EFFET, new Date('2093-01-01T00:00:00Z'));
  // Même adhérent, même formule, créé après : ce que l'ancienne recherche aurait pris.
  [demandeRenouvellement, renouvellement] = await demandeEtContrat('1', new Date('2093-01-01T00:00:00Z'), new Date('2094-01-01T00:00:00Z'));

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
    body: JSON.stringify({ email: admin.email, password: MDP_ADMIN }),
  });
  cookieAdmin = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  if (!cookieAdmin) throw new Error(`Connexion de l'admin impossible (${res.status})`);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  if (membre) {
    await prisma.subscriptionRequest.deleteMany({ where: { userId: membre.id } });
    await prisma.subscription.deleteMany({ where: { userId: membre.id } });
    await prisma.user.delete({ where: { id: membre.id } });
  }
  if (admin) {
    await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
    await prisma.user.delete({ where: { id: admin.id } });
  }
  if (grille) await prisma.pricingGrid.delete({ where: { id: grille.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Contrat PDF et grille du contrat', () => {
  it.each([
    ['depuis l\'abonnement', () => `/subscriptions/${abonnement.id}/contract`],
    ['depuis la demande approuvée', () => `/subscription-requests/${demande.id}/contract`],
  ])('%s : imprime les prix de la grille rattachée', async (_route, chemin) => {
    const { statut, type, imprime } = await telecharger(chemin());

    expect(statut).toBe(200);
    expect(type).toBe('application/pdf');
    expect(imprime.compte).toBe(admin.id);
    expect(imprime.signal).toBeInstanceOf(AbortSignal);
    expect(imprime).toMatchObject({
      smallBasketPrice: '21,00',
      largeBasketPrice: '32,00',
      price: (21 * 49).toFixed(2),
    });
  });
});

describe('Contrat PDF après un renouvellement', () => {
  it.each([
    ['depuis la première demande', () => `/subscription-requests/${demande.id}/contract`, () => abonnement, '4'],
    ['depuis le premier contrat', () => `/subscriptions/${abonnement.id}/contract`, () => abonnement, '4'],
    ['depuis la demande de renouvellement', () => `/subscription-requests/${demandeRenouvellement.id}/contract`, () => renouvellement, '1'],
    ['depuis le contrat de renouvellement', () => `/subscriptions/${renouvellement.id}/contract`, () => renouvellement, '1'],
  ])('%s : imprime son contrat et sa modalité', async (_route, chemin, contrat, modalite) => {
    const { statut, imprime } = await telecharger(chemin());

    expect(statut).toBe(200);
    expect(imprime.subscriptionNumber).toBe(contrat().subscriptionNumber);
    expect(imprime[`isPayment${modalite}`]).toBe(true);
  });
});

describe('Nom du fichier PDF', () => {
  // Noms que l'inscription accepte et qu'un en-tête HTTP refuse (hors latin-1).
  const NOMS = ['D\u2019ALMEIDA', 'ŞAHIN', 'NGUYỄN', 'LEFŒUVRE'];

  it.each([
    ['depuis l\'abonnement', () => `/subscriptions/${abonnement.id}/contract`, 'inline'],
    ['depuis la demande approuvée', () => `/subscription-requests/${demande.id}/contract`, 'attachment'],
  ])('%s : le numéro du contrat, sans le nom de famille', async (_route, chemin, mode) => {
    for (const lastName of NOMS) {
      await prisma.user.update({ where: { id: membre.id }, data: { lastName } });

      const { statut, disposition } = await telecharger(chemin());

      expect(statut, lastName).toBe(200);
      expect(disposition, lastName).toBe(`${mode}; filename="contrat-${abonnement.subscriptionNumber}.pdf"`);
    }
  });
});
