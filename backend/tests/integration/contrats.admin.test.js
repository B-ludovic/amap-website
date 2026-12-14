/* Les contrats créés par l'équipe, par le vrai routeur, contre la base de test :
   création éteinte, adresse et préfixe uniques, ferme recopiée sur les saisons,
   ce que les commandes figent, suppression d'un contrat inutilisé seulement, et
   un contrat éteint invisible pour l'adhérent sauf s'il y a une commande. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import extraContractsRoutes from '../../src/routes/extra-contracts.routes.js';
import seasonsRoutes from '../../src/routes/extra-contract-seasons.routes.js';

// Le courriel à l'équipe d'une demande se vérifie dans interet-contrat.routes.
vi.mock('../../src/services/email.service.js', () => ({ default: { sendExtraContractRequestNotice: async () => ({ success: true }) } }));

const MARQUE = `contrats-admin-${randomUUID()}`;
const COURT = MARQUE.slice(-8);
const JOUR = 24 * 60 * 60 * 1000;

let serveur;
let base;
let admin;
let membre;
let ferme;
let autreFerme;
let rang = 0;
const crees = [];

const compte = async (champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Contrat',
      lastName: `Admin${rang}`,
      role: 'MEMBER',
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

async function appel(methode, chemin, { cookie = admin.cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

// Préfixes QBA, QCA… : ni l'épicerie, ni les œufs, ni ceux que les tests posent eux-mêmes.
const LETTRES = 'ABCDEFGHIJKLMNOPQRSTUVWXY';
let numero = 0;
const valide = (champs = {}) => {
  numero += 1;
  return {
    label: `Contrat pommes ${numero}`,
    productLabel: 'pommes',
    slug: `pommes-${COURT}-${numero}`,
    numberPrefix: `Q${LETTRES[numero % 25]}${LETTRES[Math.floor(numero / 25)]}`,
    producerId: ferme.id,
    ...champs,
  };
};

async function creer(champs = {}) {
  const reponse = await appel('POST', '/extra-contracts', { body: valide(champs) });
  if (reponse.statut === 201) crees.push(reponse.corps.data.id);
  return reponse;
}

const journal = (action) => prisma.auditLog.findMany({ where: { adminId: admin.id, action }, orderBy: { createdAt: 'asc' } });

async function saisonAvecCommande(contrat, { status = 'PENDING', number = null, user = membre } = {}) {
  const saison = await prisma.extraContractSeason.create({
    data: { contractId: contrat.id, label: `Saison ${MARQUE}-${numero}`, producerId: contrat.producerId, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  const date = await prisma.extraContractDate.create({ data: { seasonId: saison.id, date: new Date(Date.now() + 40 * JOUR) } });
  const produit = await prisma.extraContractProduct.create({ data: { seasonId: saison.id, label: 'Pommes 5 kg', unitPriceCents: 1200 } });
  const commande = await prisma.extraContractOrder.create({
    data: {
      userId: user.id, seasonId: saison.id, status, number, paymentCount: 1, totalCents: 1200,
      lines: { create: [{ productId: produit.id, dateId: date.id, quantity: 1, unitPriceCents: 1200 }] },
    },
  });
  return { saison, commande };
}

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contracts', extraContractsRoutes);
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte({ role: 'ADMIN' });
  membre = await compte();
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  autreFerme = await prisma.producer.create({ data: { name: `Autre ferme ${MARQUE}`, email: `${MARQUE}-autre@example.invalid` } });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  const duTest = { contractId: { in: crees } };
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { season: duTest } } });
  await prisma.extraContractOrder.deleteMany({ where: { season: duTest } });
  await prisma.extraContractSeason.deleteMany({ where: duTest });
  await prisma.extraContractRequest.deleteMany({ where: duTest });
  await prisma.extraContract.deleteMany({ where: { id: { in: crees } } });
  await prisma.producer.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.auditLog.deleteMany({ where: { adminId: admin?.id } });
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('Création d\'un contrat', () => {
  it('est réservée à l\'équipe', async () => {
    expect((await appel('POST', '/extra-contracts', { cookie: membre.cookie, body: valide() })).statut).toBe(403);
  });

  it('crée un contrat éteint, préfixe en majuscules, et l\'écrit au journal', async () => {
    const donnees = valide({ numberPrefix: 'qmz' });
    const { statut, corps } = await appel('POST', '/extra-contracts', { body: donnees });
    crees.push(corps.data.id);

    expect(statut).toBe(201);
    expect(corps.message).toBe(`Contrat « ${donnees.label} » créé, pas encore montré aux adhérents`);
    expect(corps.data).toMatchObject({
      slug: donnees.slug, label: donnees.label, productLabel: 'pommes', numberPrefix: 'QMZ', isVisible: false,
      producer: { id: ferme.id, name: ferme.name },
    });

    const [ligne] = await journal('CREATE_EXTRA_CONTRACT');
    expect(ligne).toMatchObject({ severity: 'IMPORTANT', targetId: corps.data.id, targetLabel: donnees.label });
  });

  it('refuse une adresse mal formée ou réservée, un préfixe qui n\'a pas 3 lettres, une ferme inconnue', async () => {
    const refus = async (champs) => (await appel('POST', '/extra-contracts', { body: valide(champs) })).corps.error.message;

    expect(await refus({ slug: '' })).toBe('Ajoutez une lettre ou un chiffre au nom : la page des adhérents en a besoin');
    expect(await refus({ slug: 'Pommes bio' })).toBe('Page des adhérents : lettres sans accent, chiffres et tirets');
    expect(await refus({ slug: 'épicerie' })).toBe('Page des adhérents : lettres sans accent, chiffres et tirets');
    expect(await refus({ slug: 'me' })).toBe('Ce nom donne une page réservée par le site : changez-le');
    expect(await refus({ slug: 'saisons' })).toBe('Ce nom donne une page réservée par le site : changez-le');
    expect(await refus({ numberPrefix: 'PO' })).toBe('Préfixe : 3 lettres sans accent');
    expect(await refus({ numberPrefix: 'P0M' })).toBe('Préfixe : 3 lettres sans accent');
    expect(await refus({ productLabel: '' })).toBe('Type de produits requis');
    expect(await refus({ producerId: randomUUID() })).toBe('Ferme introuvable');
  });

  it('refuse l\'adresse ou le préfixe d\'un autre contrat', async () => {
    const adresse = await appel('POST', '/extra-contracts', { body: valide({ slug: 'epicerie' }) });
    expect(adresse).toMatchObject({ statut: 409, corps: { error: { message: '« Contrat épicerie » a déjà cette page : changez le nom, par exemple en y ajoutant la ferme' } } });

    const prefixePris = await appel('POST', '/extra-contracts', { body: valide({ numberPrefix: 'epi' }) });
    expect(prefixePris).toMatchObject({ statut: 409, corps: { error: { message: 'Le préfixe EPI est déjà celui du « Contrat épicerie »' } } });
  });
});

describe('Fiche et modification', () => {
  it('donne la fiche, ses saisons et ce qui est figé ; ne trouve pas une adresse inconnue', async () => {
    const { corps: cree } = await creer();
    const { statut, corps } = await appel('GET', `/extra-contracts/${cree.data.slug}`);

    expect(statut).toBe(200);
    expect(corps.data).toMatchObject({ id: cree.data.id, seasonsCount: 0, locks: { producer: false, productLabel: false, numberPrefix: false } });
    expect((await appel('GET', '/extra-contracts/inconnu-de-tous')).statut).toBe(404);
    expect((await appel('GET', `/extra-contracts/${cree.data.slug}`, { cookie: membre.cookie })).statut).toBe(403);
  });

  it('modifie le nom, le type, le préfixe et la visibilité, jamais l\'adresse, et journalise ce qui change', async () => {
    const { corps: cree } = await creer();

    const { statut, corps } = await appel('PUT', `/extra-contracts/${cree.data.slug}`, {
      body: { label: 'Contrat pommes bio', productLabel: 'pommes bio', numberPrefix: 'qzz', isVisible: true, slug: 'autre-adresse' },
    });

    expect(statut).toBe(200);
    expect(corps.data).toMatchObject({ slug: cree.data.slug, label: 'Contrat pommes bio', productLabel: 'pommes bio', numberPrefix: 'QZZ', isVisible: true });
    const lignes = await journal('UPDATE_EXTRA_CONTRACT');
    expect(lignes.at(-1).details).toEqual({
      before: { label: cree.data.label, productLabel: 'pommes', numberPrefix: cree.data.numberPrefix, isVisible: false },
      after: { label: 'Contrat pommes bio', productLabel: 'pommes bio', numberPrefix: 'QZZ', isVisible: true },
    });

    expect((await appel('PUT', `/extra-contracts/${cree.data.slug}`, { body: { slug: 'autre-adresse' } })).statut).toBe(400);
  });

  it('donne à une saison la ferme du contrat, et la lui recopie quand la ferme change sans commande', async () => {
    const { corps: cree } = await creer();

    const saison = await appel('POST', '/extra-contract-seasons', {
      body: { contractId: cree.data.id, label: `Pommes ${MARQUE}`, maxPaymentCount: 1, chequePayee: 'Ferme du test' },
    });
    expect(saison.statut).toBe(201);
    expect(saison.corps.data).toMatchObject({ contractId: cree.data.id, producerId: ferme.id });

    const changement = await appel('PUT', `/extra-contracts/${cree.data.slug}`, { body: { producerId: autreFerme.id } });
    expect(changement.corps.data.producer).toEqual({ id: autreFerme.id, name: autreFerme.name });
    const relue = await prisma.extraContractSeason.findUnique({ where: { id: saison.corps.data.id } });
    expect(relue.producerId).toBe(autreFerme.id);
  });

  it('refuse une saison à un contrat sans ferme', async () => {
    const { corps: cree } = await creer({ producerId: undefined });

    const { statut, corps } = await appel('POST', '/extra-contract-seasons', {
      body: { contractId: cree.data.id, label: `Sans ferme ${MARQUE}`, maxPaymentCount: 1, chequePayee: 'Ferme du test' },
    });

    expect(statut).toBe(400);
    expect(corps.error.message).toBe('Donnez d\'abord une ferme au contrat');
  });

  it('fige la ferme dès une commande, puis le type et le préfixe dès un contrat numéroté ; le nom reste libre', async () => {
    const { corps: cree } = await creer();
    const contrat = await prisma.extraContract.findUnique({ where: { id: cree.data.id } });
    const { commande } = await saisonAvecCommande(contrat);
    const modifier = (body) => appel('PUT', `/extra-contracts/${cree.data.slug}`, { body });

    const ferme1 = await modifier({ producerId: autreFerme.id });
    expect(ferme1).toMatchObject({ statut: 409, corps: { error: { message: 'Des commandes existent pour ce contrat : sa ferme ne change plus. Pour une autre ferme, créez un nouveau contrat.' } } });
    expect((await modifier({ productLabel: 'pommes à cidre' })).statut).toBe(200);

    await prisma.extraContractOrder.update({ where: { id: commande.id }, data: { status: 'ACCEPTED', number: `${cree.data.numberPrefix}-2091-001` } });
    expect(await modifier({ productLabel: 'pommes à couteau' })).toMatchObject({ statut: 409, corps: { error: { message: 'Un contrat est signé : le type de produits imprimé sur le contrat ne change plus.' } } });
    expect((await modifier({ numberPrefix: 'QYY' })).statut).toBe(409);
    expect((await modifier({ label: 'Contrat pommes du verger' })).statut).toBe(200);

    const fiche = await appel('GET', `/extra-contracts/${cree.data.slug}`);
    expect(fiche.corps.data).toMatchObject({ seasonsCount: 1, productLabel: 'pommes à cidre', locks: { producer: true, productLabel: true, numberPrefix: true } });
  });
});

describe('Vue d\'ensemble et extinction', () => {
  it('liste chaque contrat avec sa fiche, son nombre de saisons et ses intéressés', async () => {
    const { corps: cree } = await creer();

    const { corps } = await appel('GET', '/extra-contracts');
    expect(corps.data.contracts.find((c) => c.id === cree.data.id)).toEqual({
      id: cree.data.id, slug: cree.data.slug, label: cree.data.label, productLabel: 'pommes', numberPrefix: cree.data.numberPrefix,
      isVisible: false, producer: { id: ferme.id, name: ferme.name }, seasonsCount: 0, interested: 0,
    });
  });

  it('refuse d\'éteindre un contrat tant qu\'une saison est ouverte, et le dit dans sa fiche', async () => {
    const { corps: cree } = await creer({ isVisible: true });
    const contrat = await prisma.extraContract.findUnique({ where: { id: cree.data.id } });
    const { saison } = await saisonAvecCommande(contrat);
    await prisma.extraContractSeason.update({ where: { id: saison.id }, data: { status: 'OPEN' } });

    const fiche = await appel('GET', `/extra-contracts/${cree.data.slug}`);
    expect(fiche.corps.data.openSeason).toEqual({ id: saison.id, label: saison.label });

    const refus = await appel('PUT', `/extra-contracts/${cree.data.slug}`, { body: { isVisible: false } });
    expect(refus).toMatchObject({
      statut: 409,
      corps: { error: { message: `La saison « ${saison.label} » est ouverte aux commandes : fermez-la avant d'éteindre le contrat.` } },
    });

    await prisma.extraContractSeason.update({ where: { id: saison.id }, data: { status: 'CLOSED' } });
    expect((await appel('PUT', `/extra-contracts/${cree.data.slug}`, { body: { isVisible: false } })).corps.data.isVisible).toBe(false);
  });
});

describe('Suppression d\'un contrat', () => {
  it('refuse un contrat qui a une saison, supprime un contrat inutilisé et l\'écrit au journal', async () => {
    const { corps: avecSaison } = await creer();
    await appel('POST', '/extra-contract-seasons', {
      body: { contractId: avecSaison.data.id, label: `À garder ${MARQUE}`, maxPaymentCount: 1, chequePayee: 'Ferme du test' },
    });
    const refus = await appel('DELETE', `/extra-contracts/${avecSaison.data.slug}`);
    expect(refus).toMatchObject({ statut: 409, corps: { error: { message: 'Ce contrat a des saisons ou des demandes : éteignez-le plutôt, rien ne sera effacé.' } } });

    const { corps: vide } = await creer();
    expect((await appel('DELETE', `/extra-contracts/${vide.data.slug}`)).statut).toBe(200);
    expect((await appel('GET', `/extra-contracts/${vide.data.slug}`)).statut).toBe(404);
    const [ligne] = await journal('DELETE_EXTRA_CONTRACT');
    expect(ligne).toMatchObject({ targetId: vide.data.id, details: { slug: vide.data.slug } });
  });
});

describe('Un contrat éteint, côté adhérent', () => {
  const mesContrats = async (user) => (await appel('GET', '/extra-contracts/me', { cookie: user.cookie })).corps.data.map((c) => c.slug);

  it('n\'existe pas tant qu\'il est éteint, puis reçoit l\'intérêt une fois allumé', async () => {
    const { corps: cree } = await creer();
    const lea = await compte();

    expect(await mesContrats(lea)).not.toContain(cree.data.slug);
    expect((await appel('POST', `/extra-contracts/${cree.data.slug}/interest`, { cookie: lea.cookie })).statut).toBe(404);
    expect((await appel('GET', `/extra-contracts/${cree.data.slug}/season`, { cookie: lea.cookie })).statut).toBe(404);

    await appel('PUT', `/extra-contracts/${cree.data.slug}`, { body: { isVisible: true } });

    expect(await mesContrats(lea)).toContain(cree.data.slug);
    expect((await appel('POST', `/extra-contracts/${cree.data.slug}/interest`, { cookie: lea.cookie })).statut).toBe(201);
    const interet = await prisma.extraContractRequest.findFirst({ where: { userId: lea.id } });
    expect(interet).toMatchObject({ contractId: cree.data.id });
  });

  it('reste sous les yeux de qui y a un contrat accepté avec une livraison à venir', async () => {
    const { corps: cree } = await creer();
    const contrat = await prisma.extraContract.findUnique({ where: { id: cree.data.id } });
    const theo = await compte();
    const sami = await compte();
    await saisonAvecCommande(contrat, { status: 'ACCEPTED', number: `${cree.data.numberPrefix}-2091-002`, user: theo });

    expect(await mesContrats(theo)).toContain(cree.data.slug);
    expect(await mesContrats(sami)).not.toContain(cree.data.slug);
  });
});
