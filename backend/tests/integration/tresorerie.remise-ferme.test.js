/* Les chèques passent de la pochette du trésorier à la ferme : remise d'un contrat
   en un geste, corrections, vue trésorerie, export RGPD et avis à l'adhérent, par
   les vrais routeurs contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

const avis = vi.hoisted(() => vi.fn(async () => ({ success: true })));
vi.mock('../../src/services/email.service.js', () => ({
  default: { sendChequeDepositNotice: avis, sendTransferDueNotice: vi.fn(async () => ({ success: true })) },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;
const subscriptionsRoutes = (await import('../../src/routes/subscriptions.routes.js')).default;
const { checkChequeReminders } = await import('../../src/jobs/chequeReminder.job.js');

const MARQUE = `remise-ferme-${randomUUID()}`;
const MDP = 'Remise-Ferme-2026!';
const JOUR = 24 * 60 * 60 * 1000;
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let admin;
let membre;
let point;
let grille;
let rang = 0;

const compte = async (role) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: await bcrypt.hash(MDP, 4),
      firstName: 'Remise',
      lastName: `Compte${rang}`,
      role,
      emailVerified: true,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const contrat = async (cheques) => {
  rang += 1;
  const subscription = await prisma.subscription.create({
    data: {
      subscriptionNumber: `${MARQUE}-${rang}`,
      userId: membre.id,
      type: 'ANNUAL',
      basketSize: 'SMALL',
      pricingType: 'NORMAL',
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 30 * JOUR),
      endDate: new Date(Date.now() + 300 * JOUR),
      price: 980,
      deliveredWeeks: 49,
      pricingGridId: grille.id,
      pickupLocationId: point.id,
    },
  });
  for (const [i, cheque] of cheques.entries()) {
    await prisma.payment.create({
      data: {
        subscriptionId: subscription.id,
        amount: 245,
        receivedAt: new Date(),
        dueDate: new Date(Date.now() + (i + 1) * 40 * JOUR),
        ...cheque,
      },
    });
  }
  const held = cheques.filter((c) => ['RECEIVED', 'REMITTED'].includes(c.status)).length * 245;
  await prisma.subscription.update({ where: { id: subscription.id }, data: { paidAmount: held } });
  return subscription;
};

const appel = async (methode, chemin, { cookie = admin.cookie, body } = {}) => {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
};

const chequesDe = (subscription) => prisma.payment.findMany({
  where: { subscriptionId: subscription.id },
  orderBy: { dueDate: 'asc' },
});

const paye = async (subscription) => (
  await prisma.subscription.findUnique({ where: { id: subscription.id } })
).paidAmount;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/subscriptions', subscriptionsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte('ADMIN');
  membre = await compte('MEMBER');
  grille = await prisma.pricingGrid.findFirst();
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  await prisma.payment.deleteMany({ where: { subscription: { user: comptes } } });
  await prisma.subscription.deleteMany({ where: { user: comptes } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: { in: [admin.id, membre?.id].filter(Boolean) } } });
  await prisma.user.deleteMany({ where: comptes });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('La base connaît les états du chèque et du virement', () => {
  it('en main, remis à la ferme, rejeté, rendu, attendu pour un virement, et annulé avec son contrat', async () => {
    const [{ valeurs }] = await prisma.$queryRaw`SELECT enum_range(NULL::"PaymentStatus")::text[] AS valeurs`;

    expect(valeurs).toEqual(['RECEIVED', 'REMITTED', 'FAILED', 'RETURNED', 'EXPECTED', 'CANCELLED']);
  });
});

describe('Remise à la ferme des chèques d\'un contrat', () => {
  it('passe tous les chèques en main à « remis », date la remise et laisse le réglé intact', async () => {
    const subscription = await contrat([{ status: 'RECEIVED' }, { status: 'RECEIVED' }, { status: 'RECEIVED' }, { status: 'FAILED' }]);
    const avant = Date.now();

    const { statut, corps } = await appel('POST', `/subscriptions/${subscription.id}/cheques/remit`);

    expect(statut).toBe(200);
    expect(corps.message).toBe('3 chèques remis à la ferme');
    expect(corps.data).toEqual({ count: 3, paidAmount: 735 });
    const cheques = await chequesDe(subscription);
    expect(cheques.map((c) => c.status)).toEqual(['REMITTED', 'REMITTED', 'REMITTED', 'FAILED']);
    for (const cheque of cheques.slice(0, 3)) expect(cheque.remittedAt.getTime()).toBeGreaterThanOrEqual(avant - 1000);
    expect(cheques[3].remittedAt).toBeNull();
    expect(await paye(subscription)).toBe(735);

    const journal = await prisma.auditLog.findFirst({ where: { adminId: admin.id, targetId: subscription.id } });
    expect(journal.action).toBe('UPDATE_PAYMENT_STATUS');
    expect(journal.details).toMatchObject({ geste: 'REMIT_TO_FARM', montant: 735, paidAmount: 735 });
  });

  it('refuse quand plus aucun chèque n\'est en main', async () => {
    const subscription = await contrat([{ status: 'REMITTED', remittedAt: new Date() }]);

    const { statut, corps } = await appel('POST', `/subscriptions/${subscription.id}/cheques/remit`);

    expect(statut).toBe(409);
    expect(corps.error.message).toBe('Aucun chèque en main pour ce contrat');
  });

  it('répond 404 pour un contrat inconnu', async () => {
    const { statut } = await appel('POST', `/subscriptions/${randomUUID()}/cheques/remit`);

    expect(statut).toBe(404);
  });

  it('est fermée à un adhérent', async () => {
    const subscription = await contrat([{ status: 'RECEIVED' }]);

    const { statut } = await appel('POST', `/subscriptions/${subscription.id}/cheques/remit`, { cookie: membre.cookie });

    expect(statut).toBe(403);
    expect((await chequesDe(subscription))[0].status).toBe('RECEIVED');
  });
});

describe('Correction d\'un chèque', () => {
  it('remet un chèque à la ferme sans mot de passe', async () => {
    const subscription = await contrat([{ status: 'RECEIVED' }]);
    const [cheque] = await chequesDe(subscription);

    const { statut } = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${cheque.id}`, { body: { status: 'REMITTED' } });

    expect(statut).toBe(200);
    const [apres] = await chequesDe(subscription);
    expect(apres.status).toBe('REMITTED');
    expect(apres.remittedAt).not.toBeNull();
  });

  it('demande le mot de passe pour signaler un rejet, puis le contrat redevient dû d\'autant', async () => {
    const subscription = await contrat([{ status: 'REMITTED', remittedAt: new Date() }, { status: 'REMITTED', remittedAt: new Date() }]);
    const [cheque] = await chequesDe(subscription);
    const chemin = `/subscriptions/${subscription.id}/cheques/${cheque.id}`;

    const sans = await appel('PATCH', chemin, { body: { status: 'FAILED' } });
    expect(sans.statut).toBe(403);
    expect((await chequesDe(subscription))[0].status).toBe('REMITTED');

    const avec = await appel('PATCH', chemin, { body: { status: 'FAILED', password: MDP } });
    expect(avec.statut).toBe(200);
    expect(avec.corps.data.paidAmount).toBe(245);
    expect(await paye(subscription)).toBe(245);
  });

  it('efface la date de remise d\'un chèque ramené en main', async () => {
    const subscription = await contrat([{ status: 'REMITTED', remittedAt: new Date() }]);
    const [cheque] = await chequesDe(subscription);

    const { statut } = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${cheque.id}`, {
      body: { status: 'RECEIVED', password: MDP },
    });

    expect(statut).toBe(200);
    expect((await chequesDe(subscription))[0]).toMatchObject({ status: 'RECEIVED', remittedAt: null });
  });

  it.each(['DEPOSITED', 'SUCCEEDED'])('refuse l\'ancien état %s', async (ancien) => {
    const subscription = await contrat([{ status: 'RECEIVED' }]);
    const [cheque] = await chequesDe(subscription);

    const { statut } = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${cheque.id}`, { body: { status: ancien } });

    expect(statut).toBe(400);
  });
});

describe('Vue trésorerie', () => {
  it('donne la date de remise, sans retard ni dépôt en banque', async () => {
    const subscription = await contrat([{ status: 'RECEIVED' }, { status: 'REMITTED', remittedAt: new Date() }]);

    const { statut, corps } = await appel('GET', '/subscriptions/cheques');

    expect(statut).toBe(200);
    const lignes = corps.data.cheques.filter((c) => c.subscriptionId === subscription.id);
    expect(lignes.map((c) => c.status)).toEqual(['RECEIVED', 'REMITTED']);
    for (const ligne of lignes) {
      expect(ligne).toHaveProperty('remittedAt');
      expect(ligne).not.toHaveProperty('depositedAt');
      expect(ligne).not.toHaveProperty('paidAt');
      expect(ligne).not.toHaveProperty('enRetard');
    }
    expect(Object.keys(corps.data.summary)).toEqual(['CHEQUE', 'TRANSFER']);
    expect(Object.keys(corps.data.summary.CHEQUE).every((cle) => ['RECEIVED', 'REMITTED', 'FAILED', 'RETURNED'].includes(cle))).toBe(true);
  });
});

describe('Export RGPD', () => {
  it('restitue l\'état et la date de remise de chaque chèque', async () => {
    const remis = new Date('2027-01-15T10:00:00Z');
    const subscription = await contrat([{ status: 'REMITTED', remittedAt: remis }]);

    const res = await fetch(`${base}/auth/me/export`, { headers: { cookie: membre.cookie } });
    const texte = await res.text();

    expect(res.status).toBe(200);
    const donnees = JSON.parse(texte);
    const trouve = JSON.stringify(donnees).includes(subscription.subscriptionNumber);
    expect(trouve).toBe(true);
    expect(texte).toContain(remis.toISOString());
    expect(texte).not.toContain('depositedAt');
    expect(texte).not.toContain('paidAt');
  });
});

describe('Avis d\'encaissement à l\'adhérent', () => {
  it('part aussi pour un chèque déjà remis à la ferme', async () => {
    const subscription = await contrat([
      { status: 'REMITTED', remittedAt: new Date(), dueDate: new Date(Date.now() + 10 * JOUR) },
      { status: 'REMITTED', remittedAt: new Date(), dueDate: new Date(Date.now() + 100 * JOUR) },
    ]);
    const [proche] = await chequesDe(subscription);
    avis.mockClear();

    await checkChequeReminders();

    const envoye = avis.mock.calls.map(([arg]) => arg.payment.id);
    expect(envoye).toContain(proche.id);
    expect((await chequesDe(subscription))[0].reminderSentAt).not.toBeNull();
  });
});
