/* Un admin supprime le compte d'un adhérent : refusé tant qu'un contrat court, avec
   l'écran où y mettre fin ; accepté ensuite, et l'adhérent reçoit l'accusé de
   l'équipe. Par le vrai routeur, contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { contratDe } from '../helpers/contrats.js';
import { boiteDEnvoi, viderBoite, piedDePage } from '../helpers/boiteDEnvoi.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const adminRoutes = (await import('../../src/routes/admin.routes.js')).default;

const MARQUE = `suppression-admin-${randomUUID()}`;
const MDP = 'Suppression-Admin-2026!';
const EMPREINTE = bcrypt.hashSync(MDP, 4);
const JOUR = 24 * 60 * 60 * 1000;
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let admin;
let point;
let grille;
let ferme;
let saison;
let rang = 0;

const compte = async (role = 'MEMBER') => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: EMPREINTE,
      firstName: 'Camille',
      lastName: `Compte${rang}`,
      role,
      emailVerified: true,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const abonnement = (user, status) => prisma.subscription.create({
  data: {
    subscriptionNumber: `${MARQUE}-${randomUUID()}`,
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

const commande = (user, date) => prisma.extraContractOrder.create({
  data: {
    userId: user.id,
    seasonId: saison.id,
    status: 'ACCEPTED',
    paymentCount: 1,
    totalCents: 520,
    lines: { create: [{ productId: saison.products[0].id, dateId: date.id, quantity: 1, unitPriceCents: 520 }] },
  },
});

const supprimer = async (user) => {
  const res = await fetch(`${base}/admin/users/${user.id}`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json', cookie: admin.cookie },
    body: JSON.stringify({ password: MDP }),
  });
  return { statut: res.status, corps: await res.json() };
};

const estSupprime = async (user) => (await prisma.user.findUnique({ where: { id: user.id } })).deletedAt !== null;
const courrielsA = (user) => boiteDEnvoi.filter((m) => m.to === user.email);

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/admin', adminRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte('ADMIN');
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
      dates: { create: [{ date: new Date(Date.now() + 10 * JOUR) }] },
      products: { create: [{ label: 'Produit A', unitPriceCents: 520 }] },
    },
    include: { dates: true, products: true },
  });
});

beforeEach(() => {
  viderBoite();
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: comptes } });
  if (saison) await prisma.extraContractSeason.delete({ where: { id: saison.id } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  await prisma.subscription.deleteMany({ where: { user: comptes } });
  await prisma.auditLog.deleteMany({ where: { targetLabel: { startsWith: MARQUE } } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: comptes });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Un contrat en cours garde le compte ouvert', () => {
  it('refuse pendant un abonnement en cours, et dit où le résilier', async () => {
    const user = await compte();
    await abonnement(user, 'ACTIVE');

    const { statut, corps } = await supprimer(user);

    expect(statut).toBe(409);
    expect(corps.error.message).toBe('Ce compte porte un contrat en cours : résiliez son abonnement depuis « Abonnements », puis supprimez le compte.');
    expect(await estSupprime(user)).toBe(false);
    expect(courrielsA(user)).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { action: 'DELETE_USER', targetId: user.id } })).toBe(0);
  });

  it('parle de ses abonnements quand un renouvellement attend à côté du contrat actif', async () => {
    const user = await compte();
    await abonnement(user, 'ACTIVE');
    await abonnement(user, 'PENDING');

    const { corps } = await supprimer(user);

    expect(corps.error.message).toContain('résiliez ses abonnements depuis « Abonnements »');
  });

  it('refuse pendant un contrat épicerie dont une livraison reste à venir, et dit où l\'annuler', async () => {
    const user = await compte();
    await commande(user, saison.dates[0]);

    const { statut, corps } = await supprimer(user);

    expect(statut).toBe(409);
    expect(corps.error.message).toBe('Ce compte porte un contrat en cours : annulez son contrat depuis « Contrats », dans les commandes de la saison, puis supprimez le compte.');
    expect(await estSupprime(user)).toBe(false);
  });
});

describe('Sans contrat en cours', () => {
  it('supprime le compte, et l\'adhérent reçoit l\'accusé de l\'équipe', async () => {
    const user = await compte();
    await abonnement(user, 'CANCELLED');

    const { statut } = await supprimer(user);

    expect(statut).toBe(200);
    expect(await estSupprime(user)).toBe(true);
    const accuses = courrielsA(user).filter((m) => m.subject === 'Votre compte a été supprimé');
    expect(accuses).toHaveLength(1);
    expect(accuses[0].text).toContain('L\'équipe d\'Aux P\'tits Pois a fermé votre compte : la connexion n\'est plus possible');
    expect(piedDePage(accuses[0].html)).toContain('pour vous informer de la suppression de votre compte');
  });
});
