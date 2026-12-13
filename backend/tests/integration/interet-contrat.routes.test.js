/* Les routes adhérent des demandes pour les autres contrats, par le vrai
   routeur, contre la base de test : lecture, demande idempotente, nouvelle
   demande après un refus ou un accord échu, retrait d'une demande sans
   décision seulement, et les refus (contrat inconnu, adresse non confirmée,
   contact requis). Chaque demande enregistrée prévient la boîte de l'AMAP. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import extraContractsRoutes from '../../src/routes/extra-contracts.routes.js';

import { contratDe } from '../helpers/contrats.js';

const courriels = vi.hoisted(() => ({
  sendExtraContractRequestNotice: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({ default: courriels }));
const avis = courriels.sendExtraContractRequestNotice;
const MARQUE = `interet-routes-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let serveur;
let base;
let point;
let ferme;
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

beforeEach(() => avis.mockClear());

const lignes = (user) => prisma.extraContractRequest.count({ where: { userId: user.id } });

const saison = async (slug, status) => prisma.extraContractSeason.create({
  data: { contractId: await contratDe(slug), label: `${status} ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test', status },
});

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
  ferme = await prisma.producer.create({
    data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid`, phone: '0600000000', postalCode: '45300', city: 'Testville' },
  });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractRequest.deleteMany({ where: { user: users } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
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

describe('Demande et retrait', () => {
  it('enregistre la demande une fois, la montre, puis la retire', async () => {
    const leo = await adherent();

    const premier = await appel('POST', '/extra-contracts/oeufs/interest', leo);
    expect(premier.statut).toBe(201);
    expect(premier.corps).toMatchObject({ data: { status: 'PENDING' }, message: 'Demande enregistrée.' });
    const ligne = await prisma.extraContractRequest.findFirstOrThrow({ where: { userId: leo.id } });
    expect(avis).toHaveBeenCalledTimes(1);
    expect(avis).toHaveBeenCalledWith({
      id: ligne.id,
      createdAt: ligne.createdAt,
      user: expect.objectContaining({ firstName: leo.firstName, lastName: leo.lastName, email: leo.email }),
      contract: expect.objectContaining({ slug: 'oeufs', label: 'Contrat œufs' }),
    });

    const second = await appel('POST', '/extra-contracts/oeufs/interest', leo);
    expect(second.statut).toBe(200);
    expect(second.corps.message).toBe('Demande déjà enregistrée.');
    expect(second.corps.data).toEqual(premier.corps.data);
    expect(avis).toHaveBeenCalledTimes(1);
    expect(await lignes(leo)).toBe(1);

    const { corps } = await appel('GET', '/extra-contracts/me', leo);
    expect(corps.data.map((c) => [c.slug, c.myRequest])).toEqual([
      ['epicerie', null],
      ['oeufs', { status: 'PENDING', createdAt: premier.corps.data.createdAt }],
    ]);

    const retrait = await appel('DELETE', '/extra-contracts/oeufs/interest', leo);
    expect(retrait).toMatchObject({ statut: 200, corps: { message: 'Demande retirée.' } });
    expect(await lignes(leo)).toBe(0);
    expect((await appel('DELETE', '/extra-contracts/oeufs/interest', leo)).statut).toBe(200);
  });

  it('rattache l\'intérêt au contrat de son adresse', async () => {
    const nora = await adherent();

    expect((await appel('POST', '/extra-contracts/epicerie/interest', nora)).statut).toBe(201);

    const ligne = await prisma.extraContractRequest.findFirst({
      where: { userId: nora.id },
      select: { contract: { select: { slug: true } } },
    });
    expect(ligne.contract).toEqual({ slug: 'epicerie' });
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
    expect(avis).toHaveBeenCalledTimes(1);
  });

  it('redemande après un refus : la même ligne revient en attente à la date du jour, la note reste', async () => {
    const lou = await adherent();
    const avant = new Date(Date.now() - 60 * JOUR);
    const refusee = await prisma.extraContractRequest.create({
      data: {
        userId: lou.id,
        contractId: await contratDe('oeufs'),
        status: 'REJECTED',
        adminNotes: 'Contrat complet',
        processedAt: avant,
        processedBy: randomUUID(),
        createdAt: avant,
      },
    });

    const { statut, corps } = await appel('POST', '/extra-contracts/oeufs/interest', lou);

    expect(statut).toBe(200);
    expect(corps.message).toBe('Demande enregistrée.');
    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: refusee.id } });
    expect(ligne).toMatchObject({ status: 'PENDING', adminNotes: 'Contrat complet', processedAt: null, processedBy: null, seasonId: null });
    expect(Date.now() - ligne.createdAt.getTime()).toBeLessThan(60_000);
    expect(corps.data).toEqual({ status: 'PENDING', createdAt: ligne.createdAt.toISOString() });
    expect(await lignes(lou)).toBe(1);
    expect(avis).toHaveBeenCalledTimes(1);
    expect(avis.mock.calls[0][0]).toMatchObject({ id: refusee.id, createdAt: ligne.createdAt });
  });

  it('un accord échu ne se montre plus et se redemande ; un accord valable reste tel quel', async () => {
    const ana = await adherent();
    const fermee = await saison('oeufs', 'CLOSED');
    const echu = await prisma.extraContractRequest.create({
      data: { userId: ana.id, contractId: await contratDe('oeufs'), status: 'APPROVED', seasonId: fermee.id, processedAt: new Date() },
    });
    const attente = await prisma.extraContractRequest.create({
      data: { userId: ana.id, contractId: await contratDe('epicerie'), status: 'APPROVED', seasonId: null },
    });

    const lecture = await appel('GET', '/extra-contracts/me', ana);
    expect(lecture.corps.data.map((c) => [c.slug, c.myRequest?.status ?? null])).toEqual([['epicerie', 'APPROVED'], ['oeufs', null]]);

    const valable = await appel('POST', '/extra-contracts/epicerie/interest', ana);
    expect(valable.corps.message).toBe('Demande déjà enregistrée.');
    expect(avis).not.toHaveBeenCalled();
    expect(await prisma.extraContractRequest.findUnique({ where: { id: attente.id } })).toMatchObject({ status: 'APPROVED' });

    const nouvelle = await appel('POST', '/extra-contracts/oeufs/interest', ana);
    expect(nouvelle.corps.message).toBe('Demande enregistrée.');
    expect(avis).toHaveBeenCalledTimes(1);
    expect(avis.mock.calls[0][0].id).toBe(echu.id);
    expect(await prisma.extraContractRequest.findUnique({ where: { id: echu.id } })).toMatchObject({ status: 'PENDING', seasonId: null, processedAt: null });
  });

  it('ne retire ni une demande acceptée ni une refusée, retire un accord échu et une demande à l\'étude', async () => {
    const eva = await adherent();
    const contrat = async (slug, champs) => prisma.extraContractRequest.create({ data: { userId: eva.id, contractId: await contratDe(slug), ...champs } });

    await contrat('epicerie', { status: 'APPROVED' });
    const acceptee = await appel('DELETE', '/extra-contracts/epicerie/interest', eva);
    expect(acceptee.statut).toBe(409);
    expect(acceptee.corps.error.message).toMatch(/^Votre demande est acceptée : pour y renoncer, écrivez-nous à .+@.+\.$/);

    await contrat('oeufs', { status: 'REJECTED' });
    const refusee = await appel('DELETE', '/extra-contracts/oeufs/interest', eva);
    expect(refusee).toMatchObject({ statut: 409, corps: { error: { message: 'Votre demande n\'a pas été retenue : rien à retirer.' } } });
    expect(await lignes(eva)).toBe(2);

    await prisma.extraContractRequest.deleteMany({ where: { userId: eva.id } });
    await contrat('epicerie', { status: 'APPROVED', seasonId: (await saison('epicerie', 'CLOSED')).id });
    await contrat('oeufs', { status: 'IN_PROGRESS' });
    expect((await appel('DELETE', '/extra-contracts/epicerie/interest', eva)).statut).toBe(200);
    expect((await appel('DELETE', '/extra-contracts/oeufs/interest', eva)).statut).toBe(200);
    expect(await lignes(eva)).toBe(0);
  });

  it('une demande à l\'étude reste telle quelle au second envoi', async () => {
    const eli = await adherent();
    const avant = new Date(Date.now() - 10 * JOUR);
    const contacte = await prisma.extraContractRequest.create({
      data: { userId: eli.id, contractId: await contratDe('epicerie'), status: 'IN_PROGRESS', processedAt: avant, createdAt: avant },
    });

    const { statut } = await appel('POST', '/extra-contracts/epicerie/interest', eli);

    expect(statut).toBe(200);
    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: contacte.id } });
    expect(ligne).toMatchObject({ status: 'IN_PROGRESS', processedAt: avant, createdAt: avant });
    expect(avis).not.toHaveBeenCalled();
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
    expect(corps.error.message).toBe('Confirmez votre adresse email avant de faire votre demande.');
    expect(corps.error.code).toBeUndefined();
    expect(avis).not.toHaveBeenCalled();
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
    expect(avis).not.toHaveBeenCalled();
  });
});
