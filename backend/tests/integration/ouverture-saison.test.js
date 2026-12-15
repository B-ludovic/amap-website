/* Ouvrir une saison : les accords donnés hors saison s'y rattachent, et chaque compte
   ouvert concerné reçoit l'avis d'ouverture avec sa prochaine livraison. Rien à la
   fermeture ni à la réouverture. Par la vraie route, contre la base de test. */

import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { contratDe } from '../helpers/contrats.js';

const { ouverture } = vi.hoisted(() => ({ ouverture: vi.fn() }));

vi.mock('../../src/services/email.service.js', () => ({
  default: { sendExtraContractSeasonOpened: ouverture },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;

const MARQUE = `ouverture-saison-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;
const dansJours = (n) => new Date(Date.now() + n * JOUR);
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let admin;
let ferme;
let oeufs;
let rang = 0;

const compte = async (champs = {}) => {
  rang += 1;
  return prisma.user.create({
    data: { email: `${MARQUE}-${rang}@example.invalid`, password: 'inutilise', firstName: 'Ouverture', lastName: `Test${rang}`, emailVerified: true, ...champs },
  });
};

const saison = async (...jours) => {
  rang += 1;
  return prisma.extraContractSeason.create({
    data: {
      contractId: oeufs,
      label: `Œufs ${MARQUE}-${rang}`,
      producerId: ferme.id,
      chequePayee: 'Ferme du test',
      dates: { create: jours.map((jour) => ({ date: dansJours(jour) })) },
      products: { create: [{ label: 'Douzaine', unitPriceCents: 450 }] },
    },
    include: { dates: { orderBy: { date: 'asc' } } },
  });
};

const demande = async ({ status = 'APPROVED', contractId = oeufs, seasonId = null, user = null } = {}) =>
  prisma.extraContractRequest.create({ data: { userId: (user ?? await compte()).id, contractId, status, seasonId } });

const statut = async (sais, status) => {
  const res = await fetch(`${base}/extra-contract-seasons/${sais.id}/status`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie: admin },
    body: JSON.stringify({ status }),
  });
  return { code: res.status, corps: await res.json() };
};

const prevenues = () => ouverture.mock.calls.map(([arg]) => arg.id).sort();
const rattachement = async ({ id }) => (await prisma.extraContractRequest.findUnique({ where: { id } })).seasonId;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const user = await compte({ role: 'ADMIN' });
  admin = `authToken=${jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET)}`;
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  oeufs = await contratDe('oeufs');
});

beforeEach(() => {
  ouverture.mockReset().mockResolvedValue({ success: true });
});

// Une seule saison ouverte par contrat : chaque essai referme les siennes.
afterEach(async () => {
  await prisma.extraContractSeason.updateMany({ where: { producerId: ferme.id }, data: { status: 'CLOSED' } });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.extraContractRequest.deleteMany({ where: { user: comptes } });
  if (ferme) {
    await prisma.auditLog.deleteMany({ where: { targetLabel: { startsWith: `Œufs ${MARQUE}` } } });
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

describe('L\'ouverture d\'une saison', () => {
  it('prévient chaque accord qui l\'attendait, avec sa prochaine livraison, et le message les compte', async () => {
    const sais = await saison(-5, 20, 40);
    const attendues = [await demande(), await demande()];
    const supprime = await demande({ user: await compte({ deletedAt: dansJours(-1) }) });
    const sansAccord = [];
    for (const status of ['PENDING', 'IN_PROGRESS', 'REJECTED']) sansAccord.push(await demande({ status }));
    const autreContrat = await demande({ contractId: await contratDe('epicerie') });
    const close = await saison(-60);
    const dejaRattachee = await demande({ seasonId: close.id });

    const { code, corps } = await statut(sais, 'OPEN');

    expect(code).toBe(200);
    expect(corps.message).toBe(`Saison « ${sais.label} » ouverte aux commandes : 2 adhérents prévenus par email`);
    expect(prevenues()).toEqual(attendues.map(({ id }) => id).sort());
    const [[premier, options]] = ouverture.mock.calls;
    expect(premier).toMatchObject({ season: { id: sais.id, label: sais.label }, contract: { slug: 'oeufs' }, user: { email: expect.stringContaining(MARQUE) } });
    expect(options).toEqual({ prochaineLivraison: sais.dates[1].date });

    for (const rattachee of [...attendues, supprime]) expect(await rattachement(rattachee)).toBe(sais.id);
    for (const restee of [...sansAccord, autreContrat]) expect(await rattachement(restee)).toBeNull();
    expect(await rattachement(dejaRattachee)).toBe(close.id);
  });

  it('se tait quand la saison était déjà ouverte, à sa fermeture et à sa réouverture', async () => {
    const sais = await saison(20);
    await demande();
    await statut(sais, 'OPEN');
    ouverture.mockClear();

    expect((await statut(sais, 'OPEN')).code).toBe(200);
    expect((await statut(sais, 'CLOSED')).corps.message).toBe(`Saison « ${sais.label} » fermée : plus aucune commande ne peut être envoyée`);
    expect((await statut(sais, 'OPEN')).corps.message).toBe(`Saison « ${sais.label} » ouverte aux commandes`);
    expect(ouverture).not.toHaveBeenCalled();
  });

  it('compte les emails qui ne partent pas', async () => {
    const sais = await saison(20);
    await demande();
    await demande();
    ouverture.mockResolvedValueOnce({ success: false, error: new Error('quota') });

    const { corps } = await statut(sais, 'OPEN');

    expect(corps.message).toBe(`Saison « ${sais.label} » ouverte aux commandes : 1 adhérent prévenu par email ; 1 email non parti, voir Suivi des emails`);
  });
});
