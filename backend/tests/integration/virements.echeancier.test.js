/* Virements d'un contrat légumes, par les vrais routeurs contre la base de test :
   l'échéancier active le contrat, chaque virement naît attendu et ne compte
   qu'une fois reçu ; le pointage, les corrections et la trésorerie suivent. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

const courriels = vi.hoisted(() => ({
  confirmation: vi.fn(async () => ({ success: true })),
  avis: vi.fn(async () => ({ success: true })),
  avisVirement: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendSubscriptionConfirmation: courriels.confirmation,
    sendChequeDepositNotice: courriels.avis,
    sendTransferDueNotice: courriels.avisVirement,
  },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;
const subscriptionsRoutes = (await import('../../src/routes/subscriptions.routes.js')).default;
const { checkChequeReminders } = await import('../../src/jobs/chequeReminder.job.js');

const MARQUE = `virements-${randomUUID()}`;
const MDP = 'Virements-Echeancier-2026!';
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
      firstName: 'Virement',
      lastName: `Compte${rang}`,
      role,
      emailVerified: true,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const contrat = async ({ status = 'PENDING', startDate = new Date('2027-01-06T12:00:00Z') } = {}) => {
  rang += 1;
  return prisma.subscription.create({
    data: {
      subscriptionNumber: `${MARQUE}-${rang}`,
      userId: membre.id,
      type: 'ANNUAL',
      basketSize: 'SMALL',
      pricingType: 'NORMAL',
      status,
      startDate,
      endDate: new Date(startDate.getTime() + 300 * JOUR),
      price: 931,
      deliveredWeeks: 49,
      pricingGridId: grille.id,
      pickupLocationId: point.id,
    },
  });
};

const appel = async (methode, chemin, { cookie = admin.cookie, body } = {}) => {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
};

const lignesDe = (subscription) => prisma.payment.findMany({
  where: { subscriptionId: subscription.id },
  orderBy: { dueDate: 'asc' },
});

const relire = (subscription) => prisma.subscription.findUnique({ where: { id: subscription.id } });

const echeancier = async (paymentType = '4', etat = {}) => {
  const subscription = await contrat(etat);
  const reponse = await appel('POST', `/subscriptions/${subscription.id}/transfers`, { body: { paymentType } });
  return { subscription, reponse, lignes: await lignesDe(subscription) };
};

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

describe('Échéancier de virements', () => {
  it('pose quatre virements attendus sur le calendrier des chèques et active le contrat', async () => {
    courriels.confirmation.mockClear();
    const { subscription, reponse, lignes } = await echeancier('4');

    expect(reponse.statut).toBe(201);
    expect(reponse.corps.message).toBe('Échéancier de 4 virements enregistré');
    expect(lignes.map((l) => [l.method, l.status, l.receivedAt, l.checkNumber])).toEqual(
      Array(4).fill(['TRANSFER', 'EXPECTED', null, null])
    );
    expect(lignes.map((l) => l.amount)).toEqual([233, 233, 233, 232]);
    expect(lignes.map((l) => l.dueDate.toISOString())).toEqual([
      '2027-02-01T12:00:00.000Z', '2027-04-01T12:00:00.000Z', '2027-06-01T12:00:00.000Z', '2027-08-01T12:00:00.000Z',
    ]);
    expect(await relire(subscription)).toMatchObject({ status: 'ACTIVE', paidAmount: 0 });
    expect(courriels.confirmation).toHaveBeenCalledTimes(1);
    expect(courriels.confirmation.mock.calls[0][2].transfers.map((l) => l.id)).toEqual(lignes.map((l) => l.id));

    const journal = await prisma.auditLog.findFirst({ where: { adminId: admin.id, targetId: subscription.id } });
    expect(journal.action).toBe('RECORD_TRANSFER_SCHEDULE');
  });

  it('refuse un second règlement, en virements comme en chèques', async () => {
    const { subscription } = await echeancier('1');

    const virements = await appel('POST', `/subscriptions/${subscription.id}/transfers`, { body: { paymentType: '1' } });
    const cheques = await appel('POST', `/subscriptions/${subscription.id}/cheques`, { body: { paymentType: '1' } });

    expect(virements.statut).toBe(409);
    expect(cheques.statut).toBe(409);
    expect(await lignesDe(subscription)).toHaveLength(1);
  });

  it('refuse une modalité hors 1, 2 ou 4', async () => {
    const subscription = await contrat();

    const { statut } = await appel('POST', `/subscriptions/${subscription.id}/transfers`, { body: { paymentType: '3' } });

    expect(statut).toBe(400);
  });

  it('est fermé à un adhérent', async () => {
    const subscription = await contrat();

    const { statut } = await appel('POST', `/subscriptions/${subscription.id}/transfers`, {
      cookie: membre.cookie, body: { paymentType: '1' },
    });

    expect(statut).toBe(403);
    expect(await lignesDe(subscription)).toHaveLength(0);
  });
});

describe('Pointage et corrections d\'un virement', () => {
  it('passe « reçu » sans mot de passe, date l\'arrivée et compte dans le réglé', async () => {
    const { subscription, lignes } = await echeancier('2');
    const avant = Date.now();

    const { statut } = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${lignes[0].id}`, { body: { status: 'RECEIVED' } });

    expect(statut).toBe(200);
    const [recu] = await lignesDe(subscription);
    expect(recu.status).toBe('RECEIVED');
    expect(recu.receivedAt.getTime()).toBeGreaterThanOrEqual(avant - 1000);
    expect((await relire(subscription)).paidAmount).toBe(465.5);
  });

  it('demande le mot de passe pour revenir à « attendu », puis efface la date d\'arrivée', async () => {
    const { subscription, lignes } = await echeancier('1');
    const chemin = `/subscriptions/${subscription.id}/cheques/${lignes[0].id}`;
    await appel('PATCH', chemin, { body: { status: 'RECEIVED' } });

    const sans = await appel('PATCH', chemin, { body: { status: 'EXPECTED' } });
    expect(sans.statut).toBe(403);

    const avec = await appel('PATCH', chemin, { body: { status: 'EXPECTED', password: MDP } });
    expect(avec.statut).toBe(200);
    expect((await lignesDe(subscription))[0]).toMatchObject({ status: 'EXPECTED', receivedAt: null });
    expect((await relire(subscription)).paidAmount).toBe(0);
  });

  it('demande le mot de passe pour un virement manquant ou annulé', async () => {
    const { subscription, lignes } = await echeancier('2');

    const manquant = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${lignes[0].id}`, { body: { status: 'FAILED' } });
    expect(manquant.statut).toBe(403);

    const annule = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${lignes[1].id}`, {
      body: { status: 'RETURNED', password: MDP },
    });
    expect(annule.statut).toBe(200);
    expect((await lignesDe(subscription)).map((l) => l.status)).toEqual(['EXPECTED', 'RETURNED']);
  });

  it('refuse à un virement les états du chèque, et inversement', async () => {
    const { subscription, lignes } = await echeancier('1');
    const cheque = await contrat();
    await appel('POST', `/subscriptions/${cheque.id}/cheques`, { body: { paymentType: '1' } });
    const [ligneCheque] = await lignesDe(cheque);

    const remis = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${lignes[0].id}`, { body: { status: 'REMITTED' } });
    const numero = await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${lignes[0].id}`, { body: { checkNumber: '0001' } });
    const attendu = await appel('PATCH', `/subscriptions/${cheque.id}/cheques/${ligneCheque.id}`, { body: { status: 'EXPECTED', password: MDP } });

    expect([remis.statut, numero.statut, attendu.statut]).toEqual([400, 400, 400]);
  });

  it('la remise à la ferme ne prend pas un virement reçu', async () => {
    const { subscription, lignes } = await echeancier('1');
    await appel('PATCH', `/subscriptions/${subscription.id}/cheques/${lignes[0].id}`, { body: { status: 'RECEIVED' } });

    const { statut } = await appel('POST', `/subscriptions/${subscription.id}/cheques/remit`);

    expect(statut).toBe(409);
    expect((await lignesDe(subscription))[0].status).toBe('RECEIVED');
  });
});

describe('Lectures', () => {
  it('la trésorerie range les virements à part des chèques', async () => {
    const { subscription } = await echeancier('2');

    const { statut, corps } = await appel('GET', '/subscriptions/cheques');

    expect(statut).toBe(200);
    const lignes = corps.data.cheques.filter((c) => c.subscriptionId === subscription.id);
    expect(lignes.map((c) => [c.method, c.status])).toEqual([['TRANSFER', 'EXPECTED'], ['TRANSFER', 'EXPECTED']]);
    expect(corps.data.summary.TRANSFER.EXPECTED.count).toBeGreaterThanOrEqual(2);
  });

  it('l\'adhérent voit le moyen de chaque échéance dans son espace et son export', async () => {
    const { subscription } = await echeancier('1', { startDate: new Date(Date.now() - 10 * JOUR) });

    const espace = await appel('GET', '/subscriptions/me', { cookie: membre.cookie });
    const res = await fetch(`${base}/auth/me/export`, { headers: { cookie: membre.cookie } });
    const exporte = JSON.stringify(await res.json());

    const lignes = [espace.corps.data?.current, espace.corps.data?.upcoming, espace.corps.data]
      .flatMap((s) => s?.payments ?? []);
    expect(lignes.some((l) => l.method === 'TRANSFER')).toBe(true);
    expect(exporte).toContain(subscription.subscriptionNumber);
    expect(exporte).toContain('"method":"TRANSFER"');
  });

  it('l\'avis d\'encaissement des chèques ne part pas pour un virement, même reçu', async () => {
    const subscription = await contrat({ status: 'ACTIVE', startDate: new Date(Date.now() - 20 * JOUR) });
    const recu = await prisma.payment.create({
      data: {
        subscriptionId: subscription.id, method: 'TRANSFER', status: 'RECEIVED', amount: 465.5,
        receivedAt: new Date(), dueDate: new Date(Date.now() + 10 * JOUR),
      },
    });
    await prisma.payment.create({
      data: {
        subscriptionId: subscription.id, method: 'TRANSFER', status: 'EXPECTED', amount: 465.5,
        dueDate: new Date(Date.now() + 70 * JOUR),
      },
    });
    courriels.avis.mockClear();

    await checkChequeReminders();

    expect(courriels.avis.mock.calls.map(([arg]) => arg.payment.id)).not.toContain(recu.id);
    expect((await prisma.payment.findUnique({ where: { id: recu.id } })).reminderSentAt).toBeNull();
  });
});
