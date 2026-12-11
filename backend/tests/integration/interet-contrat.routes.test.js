/* Les routes adhérent des contrats œufs et épicerie, par le vrai routeur,
   contre la base de test : lecture, intérêt idempotent, redéclaration d'un
   intérêt archivé, retrait, et les refus (contrat inconnu, adresse non
   confirmée, contact requis). */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import extraContractsRoutes from '../../src/routes/extra-contracts.routes.js';

import { contratDe } from '../helpers/contrats.js';
const MARQUE = `interet-routes-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let serveur;
let base;
let point;
let rang = 0;

const adherent = async (champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Intérêt',
      lastName: `Adherent${rang}`,
      role: 'MEMBER',
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

async function appel(methode, chemin, { cookie } = {}) {
  const res = await fetch(`${base}${chemin}`, { method: methode, headers: cookie ? { cookie } : {} });
  return { statut: res.status, corps: await res.json() };
}

const lignes = (user) => prisma.extraContractRequest.count({ where: { userId: user.id } });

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

describe('Lecture des contrats œufs et épicerie', () => {
  it('refuse un visiteur sans session', async () => {
    expect((await appel('GET', '/extra-contracts/me')).statut).toBe(401);
  });

  it('donne les contrats de la table, sans intérêt enregistré', async () => {
    const camille = await adherent();

    const { statut, corps } = await appel('GET', '/extra-contracts/me', camille);

    expect(statut).toBe(200);
    expect(corps.data).toEqual([
      { slug: 'epicerie', label: 'Contrat épicerie', contactRequired: false, myRequest: null, season: null, myOrder: null },
      { slug: 'oeufs', label: 'Contrat œufs', contactRequired: false, myRequest: null, season: null, myOrder: null },
    ]);
  });
});

describe('Intérêt et retrait', () => {
  it('enregistre l\'intérêt une fois, le montre, puis le retire', async () => {
    const leo = await adherent();

    const premier = await appel('POST', '/extra-contracts/oeufs/interest', leo);
    expect(premier.statut).toBe(201);
    expect(premier.corps.data).toMatchObject({ status: 'PENDING' });

    const second = await appel('POST', '/extra-contracts/oeufs/interest', leo);
    expect(second.statut).toBe(200);
    expect(second.corps.data).toEqual(premier.corps.data);
    expect(await lignes(leo)).toBe(1);

    const { corps } = await appel('GET', '/extra-contracts/me', leo);
    expect(corps.data.map((c) => [c.slug, c.myRequest])).toEqual([
      ['epicerie', null],
      ['oeufs', { status: 'PENDING', createdAt: premier.corps.data.createdAt }],
    ]);

    expect((await appel('DELETE', '/extra-contracts/oeufs/interest', leo)).statut).toBe(200);
    expect(await lignes(leo)).toBe(0);
    expect((await appel('DELETE', '/extra-contracts/oeufs/interest', leo)).statut).toBe(200);
  });

  it('rattache l\'intérêt au contrat de son adresse', async () => {
    const nora = await adherent();

    expect((await appel('POST', '/extra-contracts/epicerie/interest', nora)).statut).toBe(201);

    const ligne = await prisma.extraContractRequest.findFirst({
      where: { userId: nora.id },
      select: { id: true, contract: { select: { slug: true } } },
    });
    expect(ligne.contract).toEqual({ slug: 'epicerie' });
    const [{ kind }] = await prisma.$queryRaw`SELECT kind FROM "ExtraContractRequest" WHERE id = ${ligne.id}`;
    expect(kind).toBeNull();
  });

  it('retire l\'intérêt du seul contrat de l\'adresse', async () => {
    const remi = await adherent();
    await appel('POST', '/extra-contracts/oeufs/interest', remi);
    await appel('POST', '/extra-contracts/epicerie/interest', remi);

    expect((await appel('DELETE', '/extra-contracts/oeufs/interest', remi)).statut).toBe(200);

    const restants = await prisma.extraContractRequest.findMany({
      where: { userId: remi.id },
      select: { contract: { select: { slug: true } } },
    });
    expect(restants).toEqual([{ contract: { slug: 'epicerie' } }]);
  });

  it('deux envois simultanés ne font qu\'une ligne', async () => {
    const ines = await adherent();

    const reponses = await Promise.all([
      appel('POST', '/extra-contracts/epicerie/interest', ines),
      appel('POST', '/extra-contracts/epicerie/interest', ines),
    ]);

    expect(reponses.map((r) => r.statut).sort()).toEqual([200, 201]);
    expect(await lignes(ines)).toBe(1);
  });

  it('redéclare un intérêt archivé : la même ligne revient en attente à la date du jour, la note reste', async () => {
    const lou = await adherent();
    const avant = new Date(Date.now() - 60 * JOUR);
    const archive = await prisma.extraContractRequest.create({
      data: {
        userId: lou.id,
        contractId: await contratDe('oeufs'),
        status: 'ARCHIVED',
        adminNotes: 'Ne répond pas',
        processedAt: avant,
        processedBy: randomUUID(),
        createdAt: avant,
      },
    });

    const { statut, corps } = await appel('POST', '/extra-contracts/oeufs/interest', lou);

    expect(statut).toBe(200);
    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: archive.id } });
    expect(ligne).toMatchObject({ status: 'PENDING', adminNotes: 'Ne répond pas', processedAt: null, processedBy: null });
    expect(Date.now() - ligne.createdAt.getTime()).toBeLessThan(60_000);
    expect(corps.data).toEqual({ status: 'PENDING', createdAt: ligne.createdAt.toISOString() });
    expect(await lignes(lou)).toBe(1);
  });

  it('un intérêt contacté reste tel quel au second envoi', async () => {
    const eli = await adherent();
    const avant = new Date(Date.now() - 10 * JOUR);
    const contacte = await prisma.extraContractRequest.create({
      data: { userId: eli.id, contractId: await contratDe('epicerie'), status: 'IN_PROGRESS', processedAt: avant, createdAt: avant },
    });

    const { statut } = await appel('POST', '/extra-contracts/epicerie/interest', eli);

    expect(statut).toBe(200);
    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: contacte.id } });
    expect(ligne).toMatchObject({ status: 'IN_PROGRESS', processedAt: avant, createdAt: avant });
  });

  it('ne trouve pas un contrat inconnu, ni l\'ancienne sorte', async () => {
    const noe = await adherent();

    const { statut, corps } = await appel('POST', '/extra-contracts/vin/interest', noe);
    expect(statut).toBe(404);
    expect(corps.error.message).toBe('Contrat introuvable');

    expect((await appel('POST', '/extra-contracts/EGGS/interest', noe)).statut).toBe(404);
    expect(await lignes(noe)).toBe(0);
  });

  it('refuse une adresse email non confirmée', async () => {
    const sacha = await adherent({ emailVerified: false });

    const { statut, corps } = await appel('POST', '/extra-contracts/oeufs/interest', sacha);

    expect(statut).toBe(403);
    expect(corps.error.code).toBeUndefined();
    expect(await lignes(sacha)).toBe(0);
  });
});

describe('Contact requis pour un contrat légumes au tarif solidaire', () => {
  it('le signale sur chaque contrat et renvoie vers l\'équipe sans nommer le partenaire', async () => {
    const maya = await adherent();
    const grille = await prisma.pricingGrid.findFirst();
    await prisma.subscription.create({
      data: {
        subscriptionNumber: `${MARQUE}-maya`,
        userId: maya.id,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'SOLIDARITY',
        status: 'ACTIVE',
        startDate: new Date(Date.now() - 30 * JOUR),
        endDate: new Date(Date.now() + 300 * JOUR),
        price: 0,
        deliveredWeeks: 49,
        pricingGridId: grille.id,
        pickupLocationId: point.id,
      },
    });

    const lecture = await appel('GET', '/extra-contracts/me', maya);
    expect(lecture.corps.data.map((c) => c.contactRequired)).toEqual([true, true]);

    const { statut, corps } = await appel('POST', '/extra-contracts/epicerie/interest', maya);
    expect(statut).toBe(403);
    expect(corps.error.code).toBe('CONTACT_REQUIRED');
    expect(corps.error.message).toContain('écrivez-nous');
    expect(corps.error.message).not.toMatch(/secours|solidaire/i);
    expect(await lignes(maya)).toBe(0);
  });
});
