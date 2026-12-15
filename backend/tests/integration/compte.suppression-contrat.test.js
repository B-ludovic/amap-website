/* Supprimer son compte, par le vrai routeur contre la base de test : refusé
   pendant un abonnement en attente, actif ou en pause, ou une commande de contrat
   annexe acceptée dont une livraison reste à venir ; accepté une fois le contrat
   terminé. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

import { contratDe } from '../helpers/contrats.js';
vi.mock('../../src/services/email.service.js', () => ({
  default: { sendAccountDeleted: vi.fn(async () => ({ success: true })) },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;

const MARQUE = `suppression-contrat-${randomUUID()}`;
const MDP = 'Suppression-Contrat-2026!';
const EMPREINTE = bcrypt.hashSync(MDP, 4);
const JOUR = 24 * 60 * 60 * 1000;
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let debut;
let point;
let grille;
let ferme;
let saison;
let rang = 0;

const adherent = async () => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: EMPREINTE,
      firstName: 'Suppression',
      lastName: `Adherent${rang}`,
      role: 'MEMBER',
      emailVerified: true,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const abonnement = (user, status) => prisma.subscription.create({
  data: {
    subscriptionNumber: `${MARQUE}-${user.id}`,
    userId: user.id,
    type: 'ANNUAL',
    basketSize: 'SMALL',
    pricingType: 'NORMAL',
    status,
    startDate: new Date(Date.now() - 30 * JOUR),
    endDate: new Date(Date.now() + 300 * JOUR),
    price: 0,
    deliveredWeeks: 49,
    pricingGridId: grille.id,
    pickupLocationId: point.id,
  },
});

const commande = (user, status, date) => prisma.extraContractOrder.create({
  data: {
    userId: user.id,
    seasonId: saison.id,
    status,
    paymentCount: 1,
    totalCents: 520,
    lines: { create: [{ productId: saison.products[0].id, dateId: date.id, quantity: 1, unitPriceCents: 520 }] },
  },
});

const supprimer = async (user) => {
  const res = await fetch(`${base}/auth/me`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', cookie: user.cookie },
    body: JSON.stringify({ password: MDP }),
  });
  return { statut: res.status, corps: await res.json() };
};

const estSupprime = async (user) => (await prisma.user.findUnique({ where: { id: user.id } })).deletedAt !== null;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  debut = new Date();

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  grille = await prisma.pricingGrid.findFirst();
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  saison = await prisma.extraContractSeason.create({
    data: {
      contractId: await contratDe('epicerie'),
      label: `Épicerie ${MARQUE}`,
      producerId: ferme.id,
      chequePayee: 'Ferme',
      dates: { create: [{ date: new Date(Date.now() - 10 * JOUR) }, { date: new Date(Date.now() + 10 * JOUR) }] },
      products: { create: [{ label: 'Produit A', unitPriceCents: 520 }] },
    },
    include: { dates: { orderBy: { date: 'asc' } }, products: true },
  });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = await prisma.user.findMany({ where: comptes, select: { id: true } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: comptes } });
  if (saison) await prisma.extraContractSeason.delete({ where: { id: saison.id } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  await prisma.subscription.deleteMany({ where: { user: comptes } });
  if (debut) {
    await prisma.auditLog.deleteMany({ where: { targetId: { in: users.map((u) => u.id) }, createdAt: { gte: debut } } });
  }
  await prisma.user.deleteMany({ where: comptes });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Un abonnement en cours garde le compte ouvert', () => {
  it.each(['PENDING', 'ACTIVE', 'PAUSED'])('refuse pendant un abonnement %s', async (status) => {
    const user = await adherent();
    await abonnement(user, status);

    const { statut, corps } = await supprimer(user);

    expect(statut).toBe(409);
    expect(corps.error.message).toContain('passe par l\'équipe');
    expect(await estSupprime(user)).toBe(false);
  });

  it('accepte une fois l\'abonnement expiré', async () => {
    const user = await adherent();
    await abonnement(user, 'EXPIRED');

    const { statut } = await supprimer(user);

    expect(statut).toBe(200);
    expect(await estSupprime(user)).toBe(true);
  });
});

describe('Une commande de contrat annexe validée ou en correction garde le compte ouvert tant qu\'une livraison reste à venir', () => {
  it('refuse avec une livraison à venir', async () => {
    const user = await adherent();
    await commande(user, 'ACCEPTED', saison.dates[1]);

    const { statut } = await supprimer(user);

    expect(statut).toBe(409);
    expect(await estSupprime(user)).toBe(false);
  });

  it('refuse avec un contrat en correction dont une livraison reste à venir', async () => {
    const user = await adherent();
    await commande(user, 'REOPENED', saison.dates[1]);

    const { statut } = await supprimer(user);

    expect(statut).toBe(409);
    expect(await estSupprime(user)).toBe(false);
  });

  it('accepte quand toutes les livraisons sont passées', async () => {
    const user = await adherent();
    await commande(user, 'ACCEPTED', saison.dates[0]);

    const { statut } = await supprimer(user);

    expect(statut).toBe(200);
    expect(await estSupprime(user)).toBe(true);
  });

  it('accepte quand la commande attend encore une réponse', async () => {
    const user = await adherent();
    await commande(user, 'PENDING', saison.dates[1]);

    const { statut } = await supprimer(user);

    expect(statut).toBe(200);
    expect(await estSupprime(user)).toBe(true);
  });
});
