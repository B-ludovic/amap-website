/* Les routes admin des demandes pour les autres contrats, par le vrai routeur,
   contre la base de test : la liste (filtres, demandes en cours, badge
   solidaire, comptes supprimés écartés) et la décision de l'équipe (à l'étude,
   accord rattaché à la saison ouverte ou à la suivante, refus, décision
   définitive, journal, un courriel à l'adhérent par décision). */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import extraContractsRoutes from '../../src/routes/extra-contracts.routes.js';
import extraContractSeasonsRoutes from '../../src/routes/extra-contract-seasons.routes.js';
import { contratDe } from '../helpers/contrats.js';

const courriels = vi.hoisted(() => ({
  sendExtraContractRequestInProgress: vi.fn(async () => ({ success: true })),
  sendExtraContractRequestApproved: vi.fn(async () => ({ success: true })),
  sendExtraContractRequestRejected: vi.fn(async () => ({ success: true })),
  sendExtraContractSeasonOpened: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({ default: courriels }));
const envois = () => Object.entries(courriels).flatMap(([nom, fn]) => fn.mock.calls.map(([demande]) => [nom, demande]));

const MARQUE = `interet-admin-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let serveur;
let base;
let point;
let ferme;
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

const interet = async (user, slug, champs = {}) => prisma.extraContractRequest.create({ data: { userId: user.id, contractId: await contratDe(slug), ...champs } });

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

beforeEach(() => Object.values(courriels).forEach((fn) => fn.mockClear()));

const journal = (action, id) => prisma.auditLog.findMany({ where: { action, targetId: id } });
const decider = (demande, body) => appel('PUT', `/extra-contracts/${demande.id}/status`, { ...admin, body });

const enCours = (corps) => Object.fromEntries(corps.data.contracts.map((c) => [c.slug, c.interested]));
const miens = (corps) => corps.data.requests.filter((r) => r.email.startsWith(MARQUE));

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contracts', extraContractsRoutes);
  app.use('/api/extra-contract-seasons', extraContractSeasonsRoutes);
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
  admin = await compte({ role: 'ADMIN' });
  membre = await compte();
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractRequest.deleteMany({ where: { user: users } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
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
    p.oeufsCamille = await interet(camille, 'oeufs', { createdAt: new Date('2026-12-02T10:00:00Z') });
    await interet(camille, 'epicerie', { status: 'IN_PROGRESS' });
    await interet(maya, 'oeufs', { createdAt: new Date('2026-12-03T10:00:00Z') });
    await interet(parti, 'oeufs');
    await interet(ancien, 'epicerie', { status: 'REJECTED' });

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
      season: null,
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
    expect((await appel('GET', '/extra-contracts?status=ARCHIVED', admin)).statut).toBe(400);
    expect((await appel('GET', '/extra-contracts?status=APPROVED', admin)).statut).toBe(200);

    const { statut, corps } = await appel('GET', '/extra-contracts?contract=miel', admin);
    expect(statut).toBe(200);
    expect(corps.data.requests).toEqual([]);
  });
});

describe('Décision de l\'équipe', () => {
  it('met à l\'étude avec tampon et note, puis n\'écrit que les notes au même statut', async () => {
    const demande = await interet(await compte(), 'oeufs');

    const etude = await decider(demande, { status: 'IN_PROGRESS', adminNotes: 'Appelée le 8/12' });
    expect(etude).toMatchObject({ statut: 200, corps: { message: 'Demande mise à l\'étude.', data: { status: 'IN_PROGRESS', adminNotes: 'Appelée le 8/12', season: null } } });
    const ligne = await prisma.extraContractRequest.findUnique({ where: { id: demande.id } });
    expect(ligne.processedBy).toBe(admin.id);
    expect(ligne.processedAt).not.toBeNull();
    const [[nom, envoi]] = envois();
    expect(nom).toBe('sendExtraContractRequestInProgress');
    expect(envoi).toEqual({
      id: demande.id,
      user: { email: expect.stringMatching(new RegExp(`^${MARQUE}`)), firstName: expect.any(String) },
      contract: { label: 'Contrat œufs', slug: 'oeufs' },
      season: null,
    });

    const garde = await decider(demande, { status: 'IN_PROGRESS' });
    expect(garde.corps).toMatchObject({ message: 'Notes enregistrées.', data: { adminNotes: 'Appelée le 8/12' } });
    expect(new Date(garde.corps.data.processedAt)).toEqual(ligne.processedAt);

    const videe = await decider(demande, { status: 'IN_PROGRESS', adminNotes: '' });
    expect(videe.corps.data.adminNotes).toBeNull();
    expect(await journal('ACCEPT_EXTRA_CONTRACT_REQUEST', demande.id)).toEqual([]);
    expect(envois()).toHaveLength(1);
  });

  it('accepte hors saison : l\'accord attend la saison qui ouvre, puis s\'y rattache', async () => {
    const demande = await interet(await compte(), 'oeufs', { status: 'IN_PROGRESS' });
    const autre = await interet(await compte(), 'epicerie');

    const accord = await decider(demande, { status: 'APPROVED' });
    expect(accord).toMatchObject({ statut: 200, corps: { message: 'Demande acceptée.', data: { status: 'APPROVED', season: null } } });
    expect(envois()).toEqual([['sendExtraContractRequestApproved', expect.objectContaining({ id: demande.id, season: null })]]);
    await decider(autre, { status: 'APPROVED' });
    const ancienne = await prisma.extraContractSeason.create({
      data: { contractId: await contratDe('oeufs'), label: `Ancienne ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test', status: 'CLOSED' },
    });
    const echu = await interet(await compte(), 'oeufs', { status: 'APPROVED', seasonId: ancienne.id });
    const enAttente = await interet(await compte(), 'oeufs');

    const saison = await prisma.extraContractSeason.create({
      data: { contractId: await contratDe('oeufs'), label: `Œufs ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test' },
    });
    await prisma.extraContractDate.create({ data: { seasonId: saison.id, date: new Date(Date.now() + 30 * JOUR) } });
    await prisma.extraContractProduct.create({ data: { seasonId: saison.id, label: 'Douzaine', unitPriceCents: 400 } });
    expect((await appel('PUT', `/extra-contract-seasons/${saison.id}/status`, { ...admin, body: { status: 'OPEN' } })).statut).toBe(200);

    expect((await prisma.extraContractRequest.findUnique({ where: { id: demande.id } })).seasonId).toBe(saison.id);
    expect((await prisma.extraContractRequest.findUnique({ where: { id: autre.id } })).seasonId).toBeNull();
    expect((await prisma.extraContractRequest.findUnique({ where: { id: echu.id } })).seasonId).toBe(ancienne.id);
    expect((await prisma.extraContractRequest.findUnique({ where: { id: enAttente.id } })).seasonId).toBeNull();
    expect(courriels.sendExtraContractSeasonOpened.mock.calls.map(([rattachee]) => rattachee.id)).toEqual([demande.id]);

    const pendant = await interet(await compte(), 'oeufs');
    courriels.sendExtraContractRequestApproved.mockClear();
    courriels.sendExtraContractSeasonOpened.mockClear();
    const ouverte = await decider(pendant, { status: 'APPROVED' });
    expect(ouverte.corps.data.season).toEqual({ id: saison.id, label: saison.label, status: 'OPEN' });
    expect(envois()).toEqual([['sendExtraContractRequestApproved', expect.objectContaining({ id: pendant.id, season: { id: saison.id, label: saison.label, status: 'OPEN' } })]]);

    const [entree] = await journal('ACCEPT_EXTRA_CONTRACT_REQUEST', pendant.id);
    expect(entree).toMatchObject({ severity: 'IMPORTANT', targetType: 'EXTRA_CONTRACT_REQUEST', details: { contract: 'Contrat œufs', seasonId: saison.id } });

    await appel('PUT', `/extra-contract-seasons/${saison.id}/status`, { ...admin, body: { status: 'CLOSED' } });
  });

  it('refuse sans saison, au journal', async () => {
    const demande = await interet(await compte(), 'epicerie');

    const refus = await decider(demande, { status: 'REJECTED', adminNotes: 'Contrat complet' });

    expect(refus).toMatchObject({ statut: 200, corps: { message: 'Demande refusée.', data: { status: 'REJECTED', adminNotes: 'Contrat complet', season: null } } });
    expect(await journal('REJECT_EXTRA_CONTRACT_REQUEST', demande.id)).toHaveLength(1);
    expect(envois()).toEqual([['sendExtraContractRequestRejected', expect.objectContaining({ id: demande.id, contract: { label: 'Contrat épicerie', slug: 'epicerie' } })]]);
  });

  it('garde la décision définitive, n\'écrit plus que les notes', async () => {
    const acceptee = await interet(await compte(), 'oeufs', { status: 'APPROVED' });
    const refusee = await interet(await compte(), 'oeufs', { status: 'REJECTED' });
    const etude = await interet(await compte(), 'oeufs', { status: 'IN_PROGRESS' });
    const deja = (message) => ({ statut: 409, corps: { error: { message } } });

    expect(await decider(acceptee, { status: 'REJECTED' })).toMatchObject(deja('Cette demande est déjà acceptée : la décision ne se change plus'));
    expect(await decider(acceptee, { status: 'IN_PROGRESS' })).toMatchObject(deja('Cette demande est déjà acceptée : la décision ne se change plus'));
    expect(await decider(acceptee, { status: 'PENDING' })).toMatchObject(deja('Cette demande est déjà acceptée : la décision ne se change plus'));
    expect(await decider(refusee, { status: 'APPROVED' })).toMatchObject(deja('Cette demande est déjà refusée : la décision ne se change plus'));
    expect(await decider(etude, { status: 'PENDING' })).toMatchObject(deja('Une demande à l\'étude ne revient pas en attente'));

    const notes = await decider(acceptee, { status: 'APPROVED', adminNotes: 'Premier contrat' });
    expect(notes.corps).toMatchObject({ message: 'Notes enregistrées.', data: { status: 'APPROVED', adminNotes: 'Premier contrat' } });
    expect(await journal('ACCEPT_EXTRA_CONTRACT_REQUEST', acceptee.id)).toEqual([]);
    expect(envois()).toEqual([]);
  });

  it('deux décisions simultanées : une seule passe, une seule entrée au journal', async () => {
    const demande = await interet(await compte(), 'epicerie');

    const reponses = await Promise.all([
      decider(demande, { status: 'APPROVED' }),
      decider(demande, { status: 'REJECTED' }),
    ]);

    expect(reponses.map((r) => r.statut).sort()).toEqual([200, 409]);
    const gagnante = reponses.find((r) => r.statut === 200).corps.data.status;
    expect((await prisma.extraContractRequest.findUnique({ where: { id: demande.id } })).status).toBe(gagnante);
    const entrees = [
      ...(await journal('ACCEPT_EXTRA_CONTRACT_REQUEST', demande.id)),
      ...(await journal('REJECT_EXTRA_CONTRACT_REQUEST', demande.id)),
    ];
    expect(entrees).toHaveLength(1);
    expect(envois()).toHaveLength(1);
    expect(envois()[0][1].id).toBe(demande.id);
  });

  it('refuse un statut inconnu, une demande inconnue et un membre', async () => {
    const demande = await interet(await compte(), 'oeufs');

    expect((await decider(demande, { status: 'ARCHIVED' })).statut).toBe(400);
    const inconnue = await appel('PUT', `/extra-contracts/${randomUUID()}/status`, { ...admin, body: { status: 'APPROVED' } });
    expect(inconnue).toMatchObject({ statut: 404, corps: { error: { message: 'Demande introuvable' } } });
    expect((await appel('PUT', `/extra-contracts/${demande.id}/status`, { ...membre, body: { status: 'APPROVED' } })).statut).toBe(403);
    expect((await prisma.extraContractRequest.findUnique({ where: { id: demande.id } })).status).toBe('PENDING');
    expect(envois()).toEqual([]);
  });
});
