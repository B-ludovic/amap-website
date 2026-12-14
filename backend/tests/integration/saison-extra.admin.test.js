/* API admin des saisons des contrats, de la route à la base : saison créée en
   brouillon, une seule ouverte par contrat, dates à minuit heure de Paris, un
   nouveau prix qui laisse les lignes envoyées à leur prix, date ou produit
   commandé jamais retiré, chaque écriture au journal. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import seasonsRoutes from '../../src/routes/extra-contract-seasons.routes.js';
import { contratDe } from '../helpers/contrats.js';

const MARQUE = `saison-admin-${randomUUID()}`;
const MDP = 'Saison-Admin-2026!';

let serveur;
let base;
let admin;
let membre;
let cookieAdmin;
let cookieMembre;
let ferme;
let epicerie;
let oeufs;
let fermesAvant;
const s = {};

async function appel(methode, chemin, body, cookie = cookieAdmin) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, json: await res.json().catch(() => null) };
}

async function connexion(user) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: MDP }),
  });
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  if (!cookie) throw new Error(`Connexion impossible (${res.status})`);
  return cookie;
}

const compte = async (nom, role) => prisma.user.create({
  data: {
    email: `${MARQUE}-${nom}@example.invalid`,
    password: await bcrypt.hash(MDP, 4),
    firstName: 'Saison',
    lastName: nom,
    role,
    emailVerified: true,
  },
});

const journal = (action) => prisma.auditLog.findMany({ where: { adminId: admin.id, action }, orderBy: { createdAt: 'asc' } });

const saisonValide = (label, contractId = epicerie) => ({
  contractId,
  label,
  maxPaymentCount: 2,
  chequePayee: 'Ferme du test',
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  admin = await compte('admin', 'ADMIN');
  membre = await compte('membre', 'MEMBER');
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  epicerie = await contratDe('epicerie');
  oeufs = await contratDe('oeufs');
  // Une saison prend la ferme de son contrat : le test prête la sienne, et rend ensuite celle d'avant.
  fermesAvant = await prisma.extraContract.findMany({ where: { id: { in: [epicerie, oeufs] } }, select: { id: true, producerId: true } });
  await prisma.extraContract.updateMany({ where: { id: { in: [epicerie, oeufs] } }, data: { producerId: ferme.id } });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  cookieAdmin = await connexion(admin);
  cookieMembre = await connexion(membre);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = [admin?.id, membre?.id].filter(Boolean);
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { userId: { in: users } } } });
  await prisma.extraContractOrder.deleteMany({ where: { userId: { in: users } } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    for (const { id, producerId } of fermesAvant ?? []) {
      await prisma.extraContract.update({ where: { id }, data: { producerId } });
    }
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.auditLog.deleteMany({ where: { adminId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

describe('API admin des saisons œufs et épicerie', () => {
  it('reste fermée à un adhérent', async () => {
    expect((await appel('GET', '/extra-contract-seasons', null, cookieMembre)).statut).toBe(403);
  });

  it('crée une saison en brouillon avec la ferme de son contrat, et refuse un champ manquant ou un contrat inconnu', async () => {
    const sansOrdre = await appel('POST', '/extra-contract-seasons', { ...saisonValide('X'), chequePayee: undefined });
    expect(sansOrdre).toMatchObject({ statut: 400, json: { error: { message: 'Bénéficiaire des règlements requis' } } });

    const sansContrat = await appel('POST', '/extra-contract-seasons', { ...saisonValide('X'), contractId: undefined });
    expect(sansContrat).toMatchObject({ statut: 400, json: { error: { message: 'Choisissez le contrat' } } });
    const contratInconnu = await appel('POST', '/extra-contract-seasons', saisonValide('X', randomUUID()));
    expect(contratInconnu).toMatchObject({ statut: 400, json: { error: { message: 'Contrat introuvable' } } });

    const { statut, json } = await appel('POST', '/extra-contract-seasons', saisonValide(`Épicerie ${MARQUE}`));
    expect(statut).toBe(201);
    expect(json.data).toMatchObject({ status: 'DRAFT', contractId: epicerie, producerId: ferme.id, maxPaymentCount: 2 });
    s.saison = json.data;

    const [ligne] = await journal('CREATE_EXTRA_CONTRACT_SEASON');
    expect(ligne).toMatchObject({ severity: 'IMPORTANT', targetId: s.saison.id, targetLabel: s.saison.label });
    expect(ligne.details).toMatchObject({ contract: 'Contrat épicerie' });
  });

  it('modifie la saison sans toucher à son contrat, et ne journalise que ce qui change', async () => {
    const { statut, json } = await appel('PUT', `/extra-contract-seasons/${s.saison.id}`, {
      contractId: oeufs, maxPaymentCount: 1, chequePayee: 'Ferme du test',
    });
    expect(statut).toBe(200);
    expect(json.data).toMatchObject({ contractId: epicerie, maxPaymentCount: 1 });

    const [ligne] = await journal('UPDATE_EXTRA_CONTRACT_SEASON');
    expect(ligne.details).toEqual({ before: { maxPaymentCount: 2 }, after: { maxPaymentCount: 1 } });
  });

  it('enregistre une date à minuit heure de Paris, et refuse un doublon', async () => {
    const juin = await appel('POST', `/extra-contract-seasons/${s.saison.id}/dates`, { date: '2027-06-02' });
    expect(juin.statut).toBe(201);
    expect(juin.json.data.date).toBe('2027-06-01T22:00:00.000Z');
    s.juin = juin.json.data;

    const decembre = await appel('POST', `/extra-contract-seasons/${s.saison.id}/dates`, { date: '2027-12-15' });
    expect(decembre.json.data.date).toBe('2027-12-14T23:00:00.000Z');
    s.decembre = decembre.json.data;

    const doublon = await appel('POST', `/extra-contract-seasons/${s.saison.id}/dates`, { date: '2027-06-02' });
    expect(doublon).toMatchObject({ statut: 409, json: { error: { message: 'Le 2 juin 2027 est déjà une date de cette saison' } } });
  });

  it('refuse d\'ouvrir une saison sans produit', async () => {
    const { statut, json } = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/status`, { status: 'OPEN' });
    expect(statut).toBe(409);
    expect(json.error.message).toBe('Une saison s\'ouvre avec au moins une date et un produit');
  });

  it('ajoute les produits à la suite, une famille vide valant aucune famille', async () => {
    const a = await appel('POST', `/extra-contract-seasons/${s.saison.id}/products`, {
      family: 'Farines', label: 'Farine A', description: '1 kg', unitPriceCents: 350,
    });
    const b = await appel('POST', `/extra-contract-seasons/${s.saison.id}/products`, {
      family: '', label: 'Son', unitPriceCents: 200,
    });
    expect(a.statut).toBe(201);
    expect(a.json.data).toMatchObject({ position: 0, unitPriceCents: 350 });
    expect(b.json.data).toMatchObject({ position: 1, family: null, description: null });
    s.farine = a.json.data;
    s.son = b.json.data;

    const prixDecimal = await appel('POST', `/extra-contract-seasons/${s.saison.id}/products`, { label: 'X', unitPriceCents: 3.5 });
    expect(prixDecimal).toMatchObject({ statut: 400, json: { error: { message: 'Prix en centimes : nombre entier requis' } } });
  });

  it('passe en 2 règlements sans livraison à désigner : la date du 2e se fixe à l\'acceptation', async () => {
    const deux = await appel('PUT', `/extra-contract-seasons/${s.saison.id}`, { maxPaymentCount: 2, secondPaymentDateId: s.decembre.id });
    expect(deux).toMatchObject({ statut: 200, json: { data: { maxPaymentCount: 2 } } });
    expect(deux.json.data).not.toHaveProperty('secondPaymentDateId');
  });

  it('ouvre la saison, en 2 règlements, et n\'en ouvre pas une seconde du même contrat', async () => {
    const ouverture = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/status`, { status: 'OPEN' });
    expect(ouverture.statut).toBe(200);
    expect(ouverture.json.data).toMatchObject({ status: 'OPEN', maxPaymentCount: 2 });

    const seconde = await appel('POST', '/extra-contract-seasons', { ...saisonValide(`Seconde ${MARQUE}`), maxPaymentCount: 1 });
    s.seconde = seconde.json.data;
    await appel('POST', `/extra-contract-seasons/${s.seconde.id}/dates`, { date: '2028-06-07' });
    await appel('POST', `/extra-contract-seasons/${s.seconde.id}/products`, { label: 'Farine', unitPriceCents: 300 });

    const refus = await appel('PUT', `/extra-contract-seasons/${s.seconde.id}/status`, { status: 'OPEN' });
    expect(refus.statut).toBe(409);
    expect(refus.json.error.message).toBe(`La saison « ${s.saison.label} » est déjà ouverte : fermez-la d'abord`);

    expect(await journal('OPEN_EXTRA_CONTRACT_SEASON')).toHaveLength(1);
  });

  it('ouvre en même temps la saison d\'un autre contrat', async () => {
    const { json } = await appel('POST', '/extra-contract-seasons', saisonValide(`Œufs ${MARQUE}`, oeufs));
    await appel('POST', `/extra-contract-seasons/${json.data.id}/dates`, { date: '2028-06-07' });
    await appel('POST', `/extra-contract-seasons/${json.data.id}/products`, { label: 'Six œufs', unitPriceCents: 300 });

    const ouverture = await appel('PUT', `/extra-contract-seasons/${json.data.id}/status`, { status: 'OPEN' });
    expect(ouverture).toMatchObject({ statut: 200, json: { data: { status: 'OPEN', contractId: oeufs } } });

    expect((await appel('PUT', `/extra-contract-seasons/${json.data.id}/status`, { status: 'CLOSED' })).statut).toBe(200);
  });

  it('change un prix pour les commandes à venir : la ligne envoyée garde le sien, journal en CRITICAL', async () => {
    s.commande = await prisma.extraContractOrder.create({
      data: {
        userId: membre.id,
        seasonId: s.saison.id,
        paymentCount: 1,
        totalCents: 700,
        lines: { create: { productId: s.farine.id, dateId: s.juin.id, quantity: 2, unitPriceCents: 350 } },
      },
      include: { lines: true },
    });

    const { statut, json } = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/products/${s.farine.id}`, { unitPriceCents: 390 });
    expect(statut).toBe(200);
    expect(json.message).toContain('celles déjà envoyées gardent le leur');
    expect(json.data.unitPriceCents).toBe(390);

    const ligne = await prisma.extraContractOrderLine.findUnique({ where: { id: s.commande.lines[0].id } });
    expect(ligne.unitPriceCents).toBe(350);

    const [prix] = await journal('UPDATE_EXTRA_CONTRACT_PRODUCT');
    expect(prix).toMatchObject({ severity: 'CRITICAL', details: { before: { unitPriceCents: 350 }, after: { unitPriceCents: 390 } } });

    await appel('PUT', `/extra-contract-seasons/${s.saison.id}/products/${s.farine.id}`, { label: 'Farine A, 1 kg' });
    const [, libelle] = await journal('UPDATE_EXTRA_CONTRACT_PRODUCT');
    expect(libelle).toMatchObject({ severity: 'IMPORTANT', details: { before: { label: 'Farine A' }, after: { label: 'Farine A, 1 kg' } } });
  });

  it('marque ce qui est commandé dans le détail, et ne compte dans la liste que les contrats validés', async () => {
    const detail = await appel('GET', `/extra-contract-seasons/${s.saison.id}`);
    expect(detail.json.data.dates.map((d) => d.ordered)).toEqual([true, false]);
    expect(detail.json.data.products.map((p) => [p.label, p.ordered])).toEqual([['Farine A, 1 kg', true], ['Son', false]]);

    const ligneDeLaSaison = async () => (await appel('GET', '/extra-contract-seasons')).json.data.seasons.find((saison) => saison.id === s.saison.id);
    // La commande de la saison date d'avant la signature, en attente : elle ne compte pas.
    expect(await ligneDeLaSaison()).toMatchObject({
      datesCount: 2, productsCount: 2, ordersCount: 0, producer: { name: ferme.name },
      contract: { slug: 'epicerie', label: 'Contrat épicerie' },
    });
    await prisma.extraContractOrder.update({ where: { id: s.commande.id }, data: { status: 'ACCEPTED' } });
    expect((await ligneDeLaSaison()).ordersCount).toBe(1);
    await prisma.extraContractOrder.update({ where: { id: s.commande.id }, data: { status: 'PENDING' } });
    expect(detail.json.data.contract).toEqual({ id: epicerie, slug: 'epicerie', label: 'Contrat épicerie' });
  });

  it('déplace une date commandée avec ses lignes, mais ne retire ni elle ni le produit commandé', async () => {
    const deplacement = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/dates/${s.juin.id}`, { date: '2027-06-09' });
    expect(deplacement.statut).toBe(200);
    expect(deplacement.json.message).toBe('Livraison déplacée au 9 juin 2027 : ce qui y était commandé suit');

    const ligne = await prisma.extraContractOrderLine.findUnique({ where: { id: s.commande.lines[0].id }, include: { date: true } });
    expect(ligne.date.date.toISOString()).toBe('2027-06-08T22:00:00.000Z');

    const [trace] = await journal('UPDATE_EXTRA_CONTRACT_DATE');
    expect(trace.details).toMatchObject({ orderLines: 1 });

    const date = await appel('DELETE', `/extra-contract-seasons/${s.saison.id}/dates/${s.juin.id}`);
    expect(date).toMatchObject({ statut: 409, json: { error: { message: 'Des commandes portent sur cette date : elle peut être déplacée, pas retirée' } } });

    const produit = await appel('DELETE', `/extra-contract-seasons/${s.saison.id}/products/${s.farine.id}`);
    expect(produit).toMatchObject({ statut: 409, json: { error: { message: 'Des commandes portent sur ce produit : il ne peut plus être retiré' } } });
  });

  it('retire une date et un produit libres, sans vider une saison ouverte', async () => {
    expect((await appel('DELETE', `/extra-contract-seasons/${s.saison.id}/dates/${s.decembre.id}`)).statut).toBe(200);
    expect((await appel('DELETE', `/extra-contract-seasons/${s.saison.id}/products/${s.son.id}`)).statut).toBe(200);
    expect(await journal('DELETE_EXTRA_CONTRACT_DATE')).toHaveLength(1);
    expect(await journal('DELETE_EXTRA_CONTRACT_PRODUCT')).toHaveLength(1);

    const derniere = await appel('DELETE', `/extra-contract-seasons/${s.saison.id}/dates/${s.juin.id}`);
    expect(derniere.json.error.message).toBe('Une saison ouverte garde au moins une date : fermez-la d\'abord');
  });

  it('ne trouve pas, depuis une saison, la date d\'une autre', async () => {
    const { statut } = await appel('PUT', `/extra-contract-seasons/${s.seconde.id}/dates/${s.juin.id}`, { date: '2028-06-14' });
    expect(statut).toBe(404);
  });

  it('range les produits dans l\'ordre envoyé, et refuse une liste périmée', async () => {
    const c = await appel('POST', `/extra-contract-seasons/${s.saison.id}/products`, { label: 'Lentilles', unitPriceCents: 450 });

    const rangement = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/products/order`, { productIds: [c.json.data.id, s.farine.id] });
    expect(rangement.statut).toBe(200);
    const detail = await appel('GET', `/extra-contract-seasons/${s.saison.id}`);
    expect(detail.json.data.products.map((p) => p.label)).toEqual(['Lentilles', 'Farine A, 1 kg']);

    const perimee = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/products/order`, { productIds: [s.farine.id] });
    expect(perimee.statut).toBe(409);
  });

  it('ferme la saison, ce qui laisse ouvrir la suivante ; un brouillon ne se ferme pas', async () => {
    const brouillon = await appel('PUT', `/extra-contract-seasons/${s.seconde.id}/status`, { status: 'CLOSED' });
    expect(brouillon).toMatchObject({ statut: 409, json: { error: { message: 'Seule une saison ouverte peut être fermée' } } });

    const fermeture = await appel('PUT', `/extra-contract-seasons/${s.saison.id}/status`, { status: 'CLOSED' });
    expect(fermeture.json.data.status).toBe('CLOSED');
    const fermetures = await journal('CLOSE_EXTRA_CONTRACT_SEASON');
    expect(fermetures.filter((ligne) => ligne.targetId === s.saison.id)).toHaveLength(1);

    const suivante = await appel('PUT', `/extra-contract-seasons/${s.seconde.id}/status`, { status: 'OPEN' });
    expect(suivante.json.data.status).toBe('OPEN');
    await appel('PUT', `/extra-contract-seasons/${s.seconde.id}/status`, { status: 'CLOSED' });
  });
});
