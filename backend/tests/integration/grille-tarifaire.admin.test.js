/* API admin des grilles tarifaires, de la route à la base : mot de passe exigé,
   date d'effet à venir, grille retirée seulement si elle est à venir et
   inutilisée, chaque geste et chaque refus au journal. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import pricingGridsRoutes from '../../src/routes/pricing-grids.routes.js';
import { createSubscriptionWithNumber } from '../../src/services/subscriptionNumber.service.js';

const MARQUE = `grille-admin-${randomUUID()}`;
const MDP_ADMIN = 'Grille-Admin-2026!';
const JOUR = '2091-01-01';
// Minuit à Paris, en hiver : 23 h UTC la veille.
const MINUIT_PARIS = new Date('2090-12-31T23:00:00Z');

let serveur;
let base;
let cookieAdmin;
let admin;
let point;

async function appel(methode, chemin, body) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie: cookieAdmin },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, json: await res.json().catch(() => null) };
}

const grilleDuTest = () => prisma.pricingGrid.findUnique({ where: { effectiveFrom: MINUIT_PARIS } });

const journal = (action) => prisma.auditLog.findMany({
  where: { adminId: admin.id, action },
  orderBy: { createdAt: 'asc' },
});

// Jours lus à Paris : en UTC, le test échouerait entre minuit et 1 h.
const aujourdHuiParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

const demain = () => {
  const [annee, mois, jour] = aujourdHuiParis().split('-').map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour + 1)).toISOString().slice(0, 10);
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  admin = await prisma.user.create({
    data: {
      email: `${MARQUE}@example.invalid`,
      password: await bcrypt.hash(MDP_ADMIN, 4),
      firstName: 'Grille',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/pricing-grids', pricingGridsRoutes);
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

  if (admin) {
    await prisma.subscriptionRequest.deleteMany({ where: { userId: admin.id } });
    await prisma.subscription.deleteMany({ where: { userId: admin.id } });
    await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
    await prisma.user.delete({ where: { id: admin.id } });
  }
  await prisma.pricingGrid.deleteMany({ where: { effectiveFrom: MINUIT_PARIS } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Ajout d\'une grille', () => {
  const nouvelle = { smallWeeklyPrice: 21, largeWeeklyPrice: 32, effectiveFrom: JOUR };

  it('refuse sans mot de passe, et le consigne', async () => {
    const { statut } = await appel('POST', '/pricing-grids', nouvelle);

    expect(statut).toBe(403);
    expect(await grilleDuTest()).toBeNull();
    expect(await journal('FAILED_ACCOUNT_REAUTH')).toHaveLength(1);
  });

  it.each([
    ['un prix au-delà du plafond', { smallWeeklyPrice: 298 }, 'Petit panier : 100 € maximum par semaine'],
    ['un prix au demi-centime', { largeWeeklyPrice: 29.805 }, 'Grand panier : au centime près'],
    ['un grand panier moins cher que le petit', { largeWeeklyPrice: 20 }, 'Le grand panier doit coûter plus cher que le petit'],
  ])('refuse %s', async (_cas, ecart, message) => {
    const { statut, json } = await appel('POST', '/pricing-grids', { ...nouvelle, ...ecart, password: MDP_ADMIN });

    expect(statut).toBe(400);
    expect(json.error.message).toBe(message);
  });

  it('refuse une date d\'effet au jour même, et le consigne', async () => {
    const { statut } = await appel('POST', '/pricing-grids', { ...nouvelle, effectiveFrom: aujourdHuiParis(), password: MDP_ADMIN });

    expect(statut).toBe(400);
    const [refus] = await journal('FAILED_PRICING_GRID_WRITE');
    expect(refus.details).toEqual({ motif: 'DATE_PASSEE', geste: 'CREATE_PRICING_GRID' });
  });

  it('enregistre une grille à venir, à minuit heure de Paris, et la consigne', async () => {
    const { statut, json } = await appel('POST', '/pricing-grids', { ...nouvelle, password: MDP_ADMIN });

    expect(statut).toBe(201);
    expect(json.message).toBe('Nouveaux prix enregistrés : ils s\'appliquent aux contrats qui commencent à partir du 1er janvier 2091, y compris ceux demandés dès aujourd\'hui. Une demande déjà envoyée garde ses prix.');
    const grille = await grilleDuTest();
    expect(grille).toMatchObject({ smallWeeklyPrice: 21, largeWeeklyPrice: 32 });
    const [trace] = await journal('CREATE_PRICING_GRID');
    expect(trace).toMatchObject({ severity: 'CRITICAL', targetId: grille.id, targetLabel: '1er janvier 2091' });
  });

  it('refuse une seconde grille le même jour', async () => {
    const { statut, json } = await appel('POST', '/pricing-grids', { ...nouvelle, largeWeeklyPrice: 33, password: MDP_ADMIN });

    expect(statut).toBe(409);
    expect(json.error.message).toBe('Une grille prend déjà effet le 1er janvier 2091');
    expect((await grilleDuTest()).largeWeeklyPrice).toBe(32);
  });
});

describe('Lecture et aperçu', () => {
  it('liste les grilles, une seule en vigueur, la nouvelle à venir avec ses formules', async () => {
    const { statut, json } = await appel('GET', '/pricing-grids');

    expect(statut).toBe(200);
    const { grids } = json.data;
    expect(grids.filter((g) => g.status === 'CURRENT')).toHaveLength(1);
    const avenir = grids.find((g) => g.effectiveFrom === MINUIT_PARIS.toISOString());
    expect(avenir).toMatchObject({ status: 'UPCOMING', subscriptionsCount: 0, requestsCount: 0 });
    expect(avenir.formulas.ANNUAL.SMALL.price).toBe(21 * 49);
  });

  it('calcule les formules d\'une grille sans l\'enregistrer', async () => {
    const avant = await prisma.pricingGrid.count();
    const { statut, json } = await appel('POST', '/pricing-grids/preview', { smallWeeklyPrice: 21, largeWeeklyPrice: 32 });

    expect(statut).toBe(200);
    expect(json.data.formulas.ANNUAL.LARGE.price).toBe(1568);
    expect(json.data.formulas.DISCOVERY.SMALL.priceSolidarity).toBe(50.4);
    expect(await prisma.pricingGrid.count()).toBe(avant);
  });
});

describe('Retrait d\'une grille', () => {
  it('refuse de retirer la grille en vigueur', async () => {
    const enVigueur = await prisma.pricingGrid.findFirst({
      where: { effectiveFrom: { lte: new Date() } },
      orderBy: { effectiveFrom: 'desc' },
    });
    const { statut } = await appel('DELETE', `/pricing-grids/${enVigueur.id}`, { password: MDP_ADMIN });

    expect(statut).toBe(409);
    expect(await prisma.pricingGrid.findUnique({ where: { id: enVigueur.id } })).not.toBeNull();
  });

  it('refuse de retirer une grille à venir déjà rattachée à un contrat', async () => {
    const grille = await grilleDuTest();
    const contrat = await createSubscriptionWithNumber({
      data: {
        userId: admin.id,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        status: 'PENDING',
        startDate: new Date('2091-01-08T00:00:00Z'),
        endDate: new Date('2091-12-31T00:00:00Z'),
        paidAmount: 0,
        pickupLocationId: point.id,
      },
    });

    const { statut, json } = await appel('DELETE', `/pricing-grids/${grille.id}`, { password: MDP_ADMIN });

    expect(statut).toBe(409);
    expect(json.error.message).toBe('Cette grille ne peut plus être retirée : 1 contrat l\'utilise');
    await prisma.subscription.delete({ where: { id: contrat.id } });
  });

  it('refuse de retirer une grille à venir déjà promise à une demande', async () => {
    const grille = await grilleDuTest();
    const demande = await prisma.subscriptionRequest.create({
      data: {
        userId: admin.id,
        firstName: admin.firstName,
        lastName: admin.lastName,
        email: admin.email,
        phone: '06 00 00 00 00',
        type: 'ANNUAL',
        basketSize: 'SMALL',
        contractStart: MINUIT_PARIS,
        contractEnd: new Date('2091-12-31T22:59:59.999Z'),
        deliveredWeeks: 49,
        pricingGridId: grille.id,
      },
    });

    const liste = await appel('GET', '/pricing-grids');
    expect(liste.json.data.grids.find((g) => g.id === grille.id)).toMatchObject({ requestsCount: 1 });

    const { statut, json } = await appel('DELETE', `/pricing-grids/${grille.id}`, { password: MDP_ADMIN });

    expect(statut).toBe(409);
    expect(json.error.message).toBe('Cette grille ne peut plus être retirée : 1 demande d\'abonnement l\'utilise');
    await prisma.subscriptionRequest.delete({ where: { id: demande.id } });
  });

  it('retire une grille à venir inutilisée, avec le mot de passe, et le consigne', async () => {
    const grille = await grilleDuTest();

    expect((await appel('DELETE', `/pricing-grids/${grille.id}`, {})).statut).toBe(403);
    const { statut, json } = await appel('DELETE', `/pricing-grids/${grille.id}`, { password: MDP_ADMIN });
    expect(statut).toBe(200);
    expect(json.message).toBe('La grille du 1er janvier 2091 est retirée');

    expect(await grilleDuTest()).toBeNull();
    const [trace] = await journal('DELETE_PRICING_GRID');
    expect(trace).toMatchObject({ severity: 'CRITICAL', targetId: grille.id });
  });
});

describe('Date d\'effet au plus tôt', () => {
  it('accepte le lendemain', async () => {
    const { statut, json } = await appel('POST', '/pricing-grids', {
      smallWeeklyPrice: 19.5, largeWeeklyPrice: 30, effectiveFrom: demain(), password: MDP_ADMIN,
    });

    expect(statut).toBe(201);
    await prisma.pricingGrid.delete({ where: { id: json.data.id } });
  });
});
