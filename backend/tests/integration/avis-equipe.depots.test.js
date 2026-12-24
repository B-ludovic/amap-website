/* Chaque dépôt prévient la boîte de l'AMAP, par les vrais routeurs et contre la
   base de test. Un relais en panne ne fait pas échouer le dépôt ; le formulaire
   public a son plafond ; une proposition reposée ne sonne pas deux fois. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import { boiteDEnvoi, viderBoite, simulerRefusSmtp, retablirSmtp } from '../helpers/boiteDEnvoi.js';
import { parisIsoDay, parisMidnight } from '../../src/utils/parisDate.js';
import { createSubscriptionWithNumber } from '../../src/services/subscriptionNumber.service.js';
import subscriptionRequestsRoutes from '../../src/routes/subscription-requests.routes.js';
import producerInquiriesRoutes from '../../src/routes/producer-inquiries.routes.js';
import producerAccessRequestsRoutes from '../../src/routes/producer-access-requests.routes.js';
import shiftsRoutes from '../../src/routes/shifts.routes.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const MARQUE = `avis-equipe-${randomUUID()}`;
const AMAP = 'contact@auxptitspois.test';
const refs = [];

let serveur;
let base;
let grille;
let point;
let permanence;
let rang = 0;

const compte = async () => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Camille',
      lastName: `Avis${rang}`,
      phone: '06 00 00 00 00',
      role: 'MEMBER',
      emailVerified: true,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const appel = async (methode, chemin, { cookie, corps } = {}) => {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    ...(corps && { body: JSON.stringify(corps) }),
  });
  const json = await res.json();
  if (json.data?.id) refs.push(json.data.id);
  return { statut: res.status, corps: json };
};

const abonnement = (user) => appel('POST', '/subscription-requests', {
  cookie: user.cookie,
  corps: { type: 'ANNUAL', basketSize: 'SMALL', paymentType: '1', paymentMethod: 'CHEQUE', street: '1 rue du Test', postalCode: '92140', city: 'Clamart' },
});
const candidature = () => {
  rang += 1;
  return appel('POST', '/producer-inquiries', {
    corps: {
      firstName: 'Nadia', lastName: 'Benali', email: `${MARQUE}-${rang}@example.invalid`, phone: '06 12 34 56 78',
      farmName: 'Ferme des Trois Chênes', address: '4 chemin des Prés', city: 'Milly-la-Forêt', postalCode: '91490',
      products: 'Légumes de saison', isBio: false,
    },
  });
};
const acces = (user) => appel('POST', '/producer-access-requests', { cookie: user.cookie, corps: { farmClaim: 'Ferme des Trois Chênes' } });
const proposition = (user) => appel('POST', `/shifts/${permanence.id}/propose`, { cookie: user.cookie });

const avecContrat = async () => {
  const user = await compte();
  await createSubscriptionWithNumber({
    data: {
      userId: user.id, type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'NORMAL', status: 'ACTIVE', paidAmount: 0,
      startDate: new Date('2095-01-01T00:00:00Z'), endDate: new Date('2095-12-31T00:00:00Z'), pickupLocationId: point.id,
    },
  });
  return user;
};

const avis = () => boiteDEnvoi.filter((m) => m.to === AMAP);

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  grille = await prisma.pricingGrid.create({
    data: { smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2001-02-03T00:00:00Z') },
  });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  permanence = await prisma.shift.create({
    data: { distributionDate: new Date('2095-06-01T16:00:00Z'), startTime: '18:00', endTime: '19:30', volunteersNeeded: 5 },
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/subscription-requests', subscriptionRequestsRoutes);
  app.use('/api/producer-inquiries', producerInquiriesRoutes);
  app.use('/api/producer-access-requests', producerAccessRequestsRoutes);
  app.use('/api/shifts', shiftsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

beforeEach(() => {
  viderBoite();
  process.env.CONTACT_EMAIL_DAILY_CAP = '1000000';
  process.env.PUBLIC_EMAIL_DAILY_CAP = '1000000';
});

afterEach(() => {
  retablirSmtp();
  delete process.env.CONTACT_EMAIL_DAILY_CAP;
  delete process.env.PUBLIC_EMAIL_DAILY_CAP;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  const demandes = await prisma.producerAccessRequest.findMany({ where: { user: users }, select: { id: true } });
  await prisma.emailLog.deleteMany({
    where: { OR: [{ to: { startsWith: MARQUE } }, { ref: { in: [...refs, ...demandes.map((d) => d.id)] } }] },
  });
  await prisma.auditLog.deleteMany({ where: { targetId: { in: demandes.map((d) => d.id) } } });
  if (permanence) await prisma.shift.delete({ where: { id: permanence.id } });
  await prisma.producerInquiry.deleteMany({ where: users });
  await prisma.subscriptionRequest.deleteMany({ where: { user: users } });
  await prisma.subscription.deleteMany({ where: { user: users } });
  await prisma.user.deleteMany({ where: users });
  if (grille) await prisma.pricingGrid.delete({ where: { id: grille.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Avis à l\'équipe au dépôt', () => {
  const DEPOTS = [
    ['demande d\'abonnement', async () => abonnement(await compte()), /^\[Abonnements\] Nouvelle demande : annuel, petit panier$/, 1],
    ['candidature de ferme', () => candidature(), /^\[Fermes\] Nouvelle candidature$/, 1],
    ['demande d\'accès producteur', async () => acces(await compte()), /^\[Fermes\] Demande d'accès/, 0],
    ['proposition de permanence', async () => proposition(await avecContrat()), /^\[Permanences\] Proposition : mercredi 1 juin 2095$/, 0],
  ];

  it.each(DEPOTS)('%s : un avis, un seul, à la boîte de l\'AMAP', async (_cas, deposer, objet, accuses) => {
    expect((await deposer()).statut).toBe(201);

    expect(avis()).toHaveLength(1);
    expect(avis()[0].subject).toMatch(objet);
    expect(avis()[0].replyTo).toContain(MARQUE);
    expect(boiteDEnvoi).toHaveLength(1 + accuses);
  });

  it.each(DEPOTS)('%s : enregistrée même si aucun courriel ne part', async (_cas, deposer) => {
    simulerRefusSmtp();

    expect((await deposer()).statut).toBe(201);
    expect(boiteDEnvoi).toHaveLength(0);
  });

  it('un dépôt refusé ne prévient personne', async () => {
    const user = await compte();
    await abonnement(user);
    await acces(user);
    viderBoite();

    expect((await abonnement(user)).statut).toBe(409);
    expect((await acces(user)).statut).toBe(409);
    expect((await proposition(user)).statut).toBe(403);
    expect(boiteDEnvoi).toHaveLength(0);
  });
});

describe('Une boîte qu\'on n\'inonde pas', () => {
  it('plafond du jour atteint : la candidature reste enregistrée et accusée, sans avis', async () => {
    await candidature();
    viderBoite();
    process.env.CONTACT_EMAIL_DAILY_CAP = String(await prisma.emailLog.count({
      where: { status: 'SENT', kind: 'PRODUCER_INQUIRY_NOTICE', sentAt: { gte: parisMidnight(parisIsoDay()) } },
    }));
    const avertissement = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { statut, corps } = await candidature();

    expect(statut).toBe(201);
    expect(await prisma.producerInquiry.count({ where: { id: corps.data.id } })).toBe(1);
    expect(avis()).toHaveLength(0);
    expect(boiteDEnvoi).toHaveLength(1);
    expect(avertissement).toHaveBeenCalledWith(expect.stringContaining('avis de candidature atteint'));
    avertissement.mockRestore();
  });

  it('retirer puis reposer sa proposition ne sonne qu\'une fois par heure', async () => {
    const user = await avecContrat();
    const { corps } = await proposition(user);
    const reposer = async () => {
      expect((await appel('DELETE', `/shifts/${permanence.id}/leave`, { cookie: user.cookie })).statut).toBe(200);
      expect((await proposition(user)).statut).toBe(201);
    };

    await reposer();
    expect(avis()).toHaveLength(1);

    await prisma.emailLog.updateMany({ where: { ref: corps.data.id }, data: { sentAt: new Date(Date.now() - 61 * 60 * 1000) } });
    await reposer();
    expect(avis()).toHaveLength(2);
  });

  it('deux adhérents sur la même permanence : un avis chacun', async () => {
    await proposition(await avecContrat());
    await proposition(await avecContrat());

    expect(avis()).toHaveLength(2);
    expect(new Set(avis().map((m) => m.replyTo)).size).toBe(2);
  });
});
