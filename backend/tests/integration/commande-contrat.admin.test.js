/* Les commandes d'une saison vues par l'équipe, de la route à la base : fermées
   à un adhérent, compte supprimé invisible, règlements dans l'ordre du contrat.
   Une commande d'avant la signature se lit encore, mais ne s'accepte ni ne se
   refuse plus. Le numéro posé à la signature : à l'année de la saison, à partir
   du plus grand, jamais en double. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

import { contratDe } from '../helpers/contrats.js';
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const { acceptWithNumber, orderNumberPrefix } = await import('../../src/services/extraContractNumber.service.js');

const MARQUE = `commande-admin-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;
// Saisons lointaines : leurs numéros ne croisent ceux d'aucun autre test. ANNEE + 1 : numéros posés à la main.
const ANNEE = 2091;

let serveur;
let base;
let ferme;
let point;
let admin;
let rang = 0;
const s = {};

const compte = async (role = 'MEMBER', champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Commande',
      lastName: `Admin${rang}`,
      phone: '06 00 00 00 00',
      role,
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

// Une route retirée ne répond pas en JSON : seul son statut se lit.
const statut = async (chemin, cookie = admin.cookie) => (await fetch(`${base}${chemin}`, { method: 'POST', headers: { cookie } })).status;
const lister = (saison, cookie) => appel('GET', `/extra-contract-seasons/${saison.id}/orders`, { cookie });

const saison = async (label, jours) => {
  const creee = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `${label} ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  const dates = [];
  for (const jour of jours) {
    dates.push(await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: jour } }));
  }
  const produit = await prisma.extraContractProduct.create({
    data: { seasonId: creee.id, family: 'Confitures', label: 'Confiture de test', unitPriceCents: 450 },
  });
  return { ...creee, dates, produit };
};

// Une ligne par date demandée, 2 pots chacune.
const commande = async (user, sais, dates = sais.dates, champs = {}) => prisma.extraContractOrder.create({
  data: {
    userId: user.id,
    seasonId: sais.id,
    paymentCount: 1,
    notes: 'Pâtes : fusilli',
    totalCents: dates.length * 900,
    ...champs,
    lines: { create: dates.map((date) => ({ productId: sais.produit.id, dateId: date.id, quantity: 2, unitPriceCents: 450 })) },
  },
});

const parisMinuit = (annee, mois, jour) => new Date(Date.UTC(annee, mois - 1, jour - 1, 22));

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte('ADMIN');
  ferme = await prisma.producer.create({
    data: {
      name: `Ferme ${MARQUE}`,
      email: `${MARQUE}-ferme@example.invalid`,
      phone: '0600000000',
      address: '3 chemin du Test',
      postalCode: '45300',
      city: 'Testville',
    },
  });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });

  // Première livraison le 6 juin 2091 : numéros EPI-2091-.
  s.lointaine = await saison('Épicerie lointaine', [parisMinuit(ANNEE, 9, 5), parisMinuit(ANNEE, 6, 6)]);
  s.entamee = await saison('Épicerie entamée', [new Date(Date.now() - 2 * JOUR), new Date(Date.now() + 60 * JOUR)]);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: users } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.subscription.deleteMany({ where: { user: users } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: users });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Commandes d\'une saison vues par l\'équipe', () => {
  it('restent fermées à un adhérent', async () => {
    const membre = await compte();
    const sienne = await commande(membre, s.lointaine);

    expect((await lister(s.lointaine, membre.cookie)).statut).toBe(403);
    expect((await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } })).status).toBe('PENDING');
  });

  it('une commande d\'avant la signature ne s\'accepte ni ne se refuse plus : les routes n\'existent pas', async () => {
    const sienne = await commande(await compte(), s.lointaine);

    for (const geste of ['accept', 'reject']) {
      expect(await statut(`/extra-contract-seasons/${s.lointaine.id}/orders/${sienne.id}/${geste}`)).toBe(404);
    }
    expect(await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } }))
      .toMatchObject({ status: 'PENDING', number: null, processedAt: null });
    expect(await prisma.extraContractPayment.count({ where: { orderId: sienne.id } })).toBe(0);
  });

  it('donnent l\'adhérent, les lignes par date et le tarif solidaire, commande d\'avant la signature comprise ; un compte supprimé n\'y est pas', async () => {
    const lina = await compte();
    const sans = await compte();
    const partie = await compte();
    await prisma.subscription.create({
      data: {
        subscriptionNumber: `${MARQUE}-solidaire`,
        userId: lina.id,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'SOLIDARITY',
        status: 'ACTIVE',
        startDate: new Date(Date.now() - 30 * JOUR),
        endDate: new Date(Date.now() + 300 * JOUR),
        price: 0,
        deliveredWeeks: 49,
        pricingGridId: (await prisma.pricingGrid.findFirst()).id,
        pickupLocationId: point.id,
      },
    });
    const passee = await commande(lina, s.entamee);
    const avenir = await commande(sans, s.entamee, [s.entamee.dates[1]]);
    await commande(partie, s.entamee);
    await prisma.user.update({ where: { id: partie.id }, data: { deletedAt: new Date() } });

    const { statut, corps } = await lister(s.entamee);
    expect(statut).toBe(200);
    expect(corps.data.season).toMatchObject({
      id: s.entamee.id, status: 'CLOSED', chequePayee: 'Ferme du test', contract: { slug: 'epicerie', label: 'Contrat épicerie' },
    });

    const ids = corps.data.orders.map((ligne) => ligne.id);
    expect(ids).toEqual([passee.id, avenir.id]);

    const [premiere, seconde] = corps.data.orders;
    expect(premiere).toMatchObject({
      status: 'PENDING',
      number: null,
      signedAt: null,
      notes: 'Pâtes : fusilli',
      totalCents: 1800,
      solidarity: true,
      user: { firstName: 'Commande', email: lina.email, phone: '06 00 00 00 00' },
    });
    expect(premiere.userId).toBeUndefined();
    expect(premiere).not.toHaveProperty('pastDelivery');
    expect(premiere.lines.map((ligne) => new Date(ligne.date).getTime())).toEqual(s.entamee.dates.map((date) => date.date.getTime()));
    expect(premiere.lines[0]).toMatchObject({ label: 'Confiture de test', family: 'Confitures', quantity: 2, unitPriceCents: 450 });
    expect(seconde).toMatchObject({ solidarity: false });
  });

  it('donnent les règlements dans l\'ordre du contrat : celui de la première livraison, puis celui à date propre', async () => {
    const signee = new Date();
    const sienne = await commande(await compte(), s.lointaine, undefined, {
      status: 'ACCEPTED', number: `EPI-${ANNEE + 1}-003`, paymentCount: 2, totalCents: 1800, signedAt: signee, processedAt: signee,
    });
    // Insérés à l'envers : l'ordre ne dépend pas de celui de la base.
    await prisma.extraContractPayment.create({ data: { orderId: sienne.id, dueDate: parisMinuit(ANNEE, 7, 20), amountCents: 800 } });
    await prisma.extraContractPayment.create({ data: { orderId: sienne.id, dateId: s.lointaine.dates[1].id, amountCents: 1000 } });

    const { corps } = await lister(s.lointaine);
    const listee = corps.data.orders.find((ligne) => ligne.id === sienne.id);
    expect(listee.paymentMethod).toBe('CHEQUE');
    expect(listee.signedAt).toBe(signee.toISOString());
    expect(listee.payments.map(({ amountCents, atDelivery, dueDate }) => ({ amountCents, atDelivery, dueDate: new Date(dueDate).getTime() }))).toEqual([
      { amountCents: 1000, atDelivery: true, dueDate: s.lointaine.dates[1].date.getTime() },
      { amountCents: 800, atDelivery: false, dueDate: parisMinuit(ANNEE, 7, 20).getTime() },
    ]);
  });

  it('répondent 404 à une saison inconnue', async () => {
    expect((await lister({ id: randomUUID() })).statut).toBe(404);
  });
});

describe('Numéro posé à la signature', () => {
  const prefixe = () => orderNumberPrefix('EPI', parisMinuit(ANNEE, 6, 6));
  // Ce que fait la signature : le numéro libre, posé dans la même transaction.
  const numeroter = (sienne) => acceptWithNumber(async (tx, numberFor) => tx.extraContractOrder.update({
    where: { id: sienne.id },
    data: { status: 'ACCEPTED', number: await numberFor(prefixe()) },
    select: { number: true },
  }));

  it('prend l\'année de la première livraison, à l\'heure de Paris', () => {
    expect(prefixe()).toBe(`EPI-${ANNEE}-`);
    // 31 décembre 23 h 30 en UTC : déjà le 1er janvier à Paris.
    expect(orderNumberPrefix('EPI', new Date(Date.UTC(ANNEE, 11, 31, 23, 30)))).toBe(`EPI-${ANNEE + 1}-`);
  });

  it('part du plus grand numéro de l\'année, pas du nombre de commandes', async () => {
    const posee = await commande(await compte(), s.lointaine, undefined, { status: 'ACCEPTED', number: `EPI-${ANNEE}-009` });
    const suivante = await commande(await compte(), s.lointaine);

    expect((await numeroter(suivante)).number).toBe(`EPI-${ANNEE}-010`);
    await prisma.extraContractOrderLine.deleteMany({ where: { orderId: posee.id } });
    await prisma.extraContractOrder.delete({ where: { id: posee.id } });
  });

  it('donne des numéros distincts à six signatures simultanées', async () => {
    const avant = await prisma.extraContractOrder.count({ where: { number: { startsWith: prefixe() } } });
    const commandes = [];
    for (let i = 0; i < 6; i += 1) commandes.push(await commande(await compte(), s.lointaine));

    const numeros = (await Promise.all(commandes.map(numeroter))).map((c) => c.number);
    expect(new Set(numeros).size).toBe(6);
    expect(await prisma.extraContractOrder.count({ where: { number: { startsWith: prefixe() } } })).toBe(avant + 6);
  });

  it('fait attendre la signature suivante au lieu de la laisser prendre le même numéro', async () => {
    const [premiere, seconde] = [await commande(await compte(), s.lointaine), await commande(await compte(), s.lointaine)];
    const essais = { premiere: 0, seconde: 0 };
    let numerotee;
    const premiereNumerotee = new Promise((resolve) => { numerotee = resolve; });
    let liberer;
    const liberee = new Promise((resolve) => { liberer = resolve; });

    const signer = (cible, cle, avantEcriture) => acceptWithNumber(async (tx, numberFor) => {
      essais[cle] += 1;
      const number = await numberFor(prefixe());
      if (essais[cle] === 1) await avantEcriture();
      return tx.extraContractOrder.update({ where: { id: cible.id }, data: { status: 'ACCEPTED', number }, select: { number: true } });
    });

    const signaturePremiere = signer(premiere, 'premiere', () => { numerotee(); return liberee; });
    await premiereNumerotee;
    const signatureSeconde = signer(seconde, 'seconde', async () => {});
    // Le temps que la seconde lise le même maximum, si rien ne l'arrête.
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    liberer();

    const [a, b] = await Promise.all([signaturePremiere, signatureSeconde]);
    expect(essais).toEqual({ premiere: 1, seconde: 1 });
    expect(Number.parseInt(b.number.slice(prefixe().length), 10)).toBe(Number.parseInt(a.number.slice(prefixe().length), 10) + 1);
  });
});
