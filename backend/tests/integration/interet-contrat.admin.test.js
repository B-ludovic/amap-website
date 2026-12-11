/* Les routes admin des contrats œufs et épicerie, par le vrai routeur, contre
   la base de test : la liste (filtres, comptes en cours, badge solidaire, comptes
   supprimés écartés) et le suivi d'un intérêt (statut, tampon, notes). */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import extraContractsRoutes from '../../src/routes/extra-contracts.routes.js';
import { contratDe } from '../helpers/contrats.js';

const MARQUE = `interet-admin-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let serveur;
let base;
let point;
let rang = 0;
let admin;
let membre;
const p = {};

const compte = async (champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: `Prénom${rang}`,
      lastName: `Nom${rang}`,
      phone: '0600000000',
      role: 'MEMBER',
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const interet = async (user, kind, champs = {}) => prisma.extraContractRequest.create({ data: { userId: user.id, kind, contractId: await contratDe(kind), ...champs } });

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

const enCours = (corps) => Object.fromEntries(corps.data.contracts.map((c) => [c.slug, c.interested]));
const miens = (corps) => corps.data.requests.filter((r) => r.email.startsWith(MARQUE));

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contracts', extraContractsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  admin = await compte({ role: 'ADMIN' });
  membre = await compte();
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractRequest.deleteMany({ where: { user: users } });
  await prisma.subscription.deleteMany({ where: { user: users } });
  await prisma.user.deleteMany({ where: users });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Liste des intérêts', () => {
  it('est réservée à l\'administration', async () => {
    expect((await appel('GET', '/extra-contracts', membre)).statut).toBe(403);
  });

  it('compte les intérêts en cours, signale le tarif solidaire et écarte les comptes supprimés', async () => {
    const avant = enCours((await appel('GET', '/extra-contracts', admin)).corps);

    const camille = await compte();
    const maya = await compte();
    const parti = await compte({ deletedAt: new Date() });
    const ancien = await compte();
    const grille = await prisma.pricingGrid.findFirst();
    await prisma.subscription.create({
      data: {
        subscriptionNumber: `${MARQUE}-maya`, userId: maya.id, type: 'ANNUAL', basketSize: 'SMALL',
        pricingType: 'SOLIDARITY', status: 'ACTIVE',
        startDate: new Date(Date.now() - 30 * JOUR), endDate: new Date(Date.now() + 300 * JOUR),
        price: 0, deliveredWeeks: 49, pricingGridId: grille.id, pickupLocationId: point.id,
      },
    });
    p.oeufsCamille = await interet(camille, 'EGGS', { createdAt: new Date('2026-12-02T10:00:00Z') });
    await interet(camille, 'GROCERY', { status: 'IN_PROGRESS' });
    await interet(maya, 'EGGS', { createdAt: new Date('2026-12-03T10:00:00Z') });
    await interet(parti, 'EGGS');
    await interet(ancien, 'GROCERY', { status: 'ARCHIVED' });

    const { statut, corps } = await appel('GET', '/extra-contracts', admin);

    expect(statut).toBe(200);
    expect(corps.data.contracts.map(({ slug, label }) => ({ slug, label }))).toEqual([
      { slug: 'epicerie', label: 'Contrat épicerie' },
      { slug: 'oeufs', label: 'Contrat œufs' },
    ]);
    expect(enCours(corps)).toEqual({ oeufs: avant.oeufs + 2, epicerie: avant.epicerie + 1 });

    const lignes = miens(corps);
    expect(lignes.map((l) => l.email)).not.toContain(parti.email);
    expect(lignes).toHaveLength(4);
    expect(lignes.find((l) => l.id === p.oeufsCamille.id)).toEqual({
      id: p.oeufsCamille.id,
      contract: { slug: 'oeufs' },
      status: 'PENDING',
      adminNotes: null,
      processedAt: null,
      createdAt: p.oeufsCamille.createdAt.toISOString(),
      firstName: camille.firstName,
      lastName: camille.lastName,
      email: camille.email,
      phone: camille.phone,
      solidarity: false,
    });
    expect(lignes.filter((l) => l.solidarity).map((l) => l.email)).toEqual([maya.email]);
  });

  it('filtre par contrat et par statut', async () => {
    const { corps } = await appel('GET', '/extra-contracts?contract=oeufs&status=PENDING', admin);

    expect(miens(corps).map((l) => [l.contract.slug, l.status])).toEqual([['oeufs', 'PENDING'], ['oeufs', 'PENDING']]);
  });

  it('refuse un statut inconnu, et ne trouve rien pour un contrat inconnu', async () => {
    expect((await appel('GET', '/extra-contracts?status=APPROVED', admin)).statut).toBe(400);

    const { statut, corps } = await appel('GET', '/extra-contracts?contract=miel', admin);
    expect(statut).toBe(200);
    expect(corps.data.requests).toEqual([]);
  });
});

describe('Suivi d\'un intérêt', () => {
  const suivre = (body) => appel('PUT', `/extra-contracts/${p.oeufsCamille.id}/status`, { ...admin, body });

  it('pose le tampon au premier contact et le garde, garde la note quand elle n\'est pas envoyée', async () => {
    const contacte = await suivre({ status: 'IN_PROGRESS', adminNotes: 'Appelée le 8/12' });
    expect(contacte.statut).toBe(200);
    expect(contacte.corps.data).toMatchObject({ status: 'IN_PROGRESS', adminNotes: 'Appelée le 8/12' });

    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: p.oeufsCamille.id } });
    expect(ligne.processedBy).toBe(admin.id);
    expect(ligne.processedAt).not.toBeNull();

    const archive = await suivre({ status: 'ARCHIVED' });
    expect(archive.corps.data.adminNotes).toBe('Appelée le 8/12');
    expect(new Date(archive.corps.data.processedAt)).toEqual(ligne.processedAt);
  });

  it('efface la note vidée, et le tampon au retour en attente', async () => {
    const { corps } = await suivre({ status: 'PENDING', adminNotes: '' });

    expect(corps.data).toMatchObject({ status: 'PENDING', adminNotes: null, processedAt: null });
    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: p.oeufsCamille.id } });
    expect(ligne.processedBy).toBeNull();
  });

  it('refuse un statut de la phase B, un intérêt inconnu et un membre', async () => {
    expect((await suivre({ status: 'APPROVED' })).statut).toBe(400);
    expect((await appel('PUT', `/extra-contracts/${randomUUID()}/status`, { ...admin, body: { status: 'ARCHIVED' } })).statut).toBe(404);
    expect((await appel('PUT', `/extra-contracts/${p.oeufsCamille.id}/status`, { ...membre, body: { status: 'ARCHIVED' } })).statut).toBe(403);
  });
});
