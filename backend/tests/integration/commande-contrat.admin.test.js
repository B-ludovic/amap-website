/* L'équipe accepte ou refuse une commande épicerie, de la route à la base :
   numéro à l'année de la saison et jamais en double, livraison passée qui
   bloque l'acceptation, retrait de l'adhérent qui ne croise jamais une
   acceptation, compte supprimé invisible, chaque décision au journal. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

const courriels = vi.hoisted(() => ({
  sendExtraContractOrderAccepted: vi.fn(async () => ({ success: true })),
  sendExtraContractOrderRejected: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({ default: courriels }));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const extraContractsRoutes = (await import('../../src/routes/extra-contracts.routes.js')).default;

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

const accepter = (saison, commande, body) => appel('POST', `/extra-contract-seasons/${saison.id}/orders/${commande.id}/accept`, { body });
const refuser = (saison, commande, body) => appel('POST', `/extra-contract-seasons/${saison.id}/orders/${commande.id}/reject`, { body });
const lister = (saison, cookie) => appel('GET', `/extra-contract-seasons/${saison.id}/orders`, { cookie });

const journal = (action) => prisma.auditLog.findMany({ where: { adminId: admin.id, action }, orderBy: { createdAt: 'asc' } });

const saison = async (label, jours) => {
  const creee = await prisma.extraContractSeason.create({
    data: { kind: 'GROCERY', label: `${label} ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status: 'CLOSED' },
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
  app.use('/api/extra-contracts', extraContractsRoutes);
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

beforeEach(() => {
  courriels.sendExtraContractOrderAccepted.mockClear();
  courriels.sendExtraContractOrderRejected.mockClear();
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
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
    expect((await appel('POST', `/extra-contract-seasons/${s.lointaine.id}/orders/${sienne.id}/accept`, { cookie: membre.cookie })).statut).toBe(403);
    expect((await appel('POST', `/extra-contract-seasons/${s.lointaine.id}/orders/${sienne.id}/reject`, { cookie: membre.cookie })).statut).toBe(403);
    expect((await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } })).status).toBe('PENDING');
  });

  it('donnent l\'adhérent, les lignes par date, le tarif solidaire et la livraison passée ; un compte supprimé n\'y est pas', async () => {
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
    expect(corps.data.season).toMatchObject({ id: s.entamee.id, kind: 'GROCERY', status: 'CLOSED', chequePayee: 'Ferme du test' });

    const ids = corps.data.orders.map((ligne) => ligne.id);
    expect(ids).toEqual([passee.id, avenir.id]);

    const [premiere, seconde] = corps.data.orders;
    expect(premiere).toMatchObject({
      status: 'PENDING',
      number: null,
      notes: 'Pâtes : fusilli',
      totalCents: 1800,
      solidarity: true,
      pastDelivery: true,
      user: { firstName: 'Commande', email: lina.email, phone: '06 00 00 00 00' },
    });
    expect(premiere.userId).toBeUndefined();
    expect(premiere.lines.map((ligne) => new Date(ligne.date).getTime())).toEqual(s.entamee.dates.map((date) => date.date.getTime()));
    expect(premiere.lines[0]).toMatchObject({ label: 'Confiture de test', family: 'Confitures', quantity: 2, unitPriceCents: 450 });
    expect(seconde).toMatchObject({ solidarity: false, pastDelivery: false });
  });

  it('répondent 404 à une saison inconnue', async () => {
    expect((await lister({ id: randomUUID() })).statut).toBe(404);
  });
});

describe('Acceptation', () => {
  it('pose le numéro à l\'année de la saison, la note et le tampon, écrit au journal et prévient l\'adhérent', async () => {
    const ana = await compte();
    const sienne = await commande(ana, s.lointaine);

    const { statut, corps } = await accepter(s.lointaine, sienne, { adminNotes: '  Chèques reçus à la distribution  ' });
    expect(statut).toBe(200);
    expect(corps.data).toMatchObject({ id: sienne.id, status: 'ACCEPTED', number: `EPI-${ANNEE}-001` });

    const enBase = await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } });
    expect(enBase).toMatchObject({ status: 'ACCEPTED', number: `EPI-${ANNEE}-001`, adminNotes: 'Chèques reçus à la distribution', processedBy: admin.id });
    expect(enBase.processedAt).toBeInstanceOf(Date);

    const [ligne] = await journal('ACCEPT_EXTRA_CONTRACT_ORDER');
    expect(ligne).toMatchObject({ severity: 'IMPORTANT', targetType: 'EXTRA_CONTRACT_ORDER', targetId: sienne.id, targetLabel: ana.email });
    expect(ligne.details).toMatchObject({ number: `EPI-${ANNEE}-001`, seasonId: s.lointaine.id, totalCents: 1800 });

    expect(courriels.sendExtraContractOrderAccepted).toHaveBeenCalledTimes(1);
    const [envoyee] = courriels.sendExtraContractOrderAccepted.mock.calls[0];
    expect(envoyee).toMatchObject({
      number: `EPI-${ANNEE}-001`,
      paymentCount: 1,
      notes: 'Pâtes : fusilli',
      user: { email: ana.email, firstName: 'Commande' },
      season: { kind: 'GROCERY', label: s.lointaine.label, chequePayee: 'Ferme du test' },
    });
    expect(envoyee.season.producer).toEqual({
      name: ferme.name, address: '3 chemin du Test', postalCode: '45300', city: 'Testville', email: ferme.email,
    });
    // Par date de livraison : juin avant septembre, quel que soit l'ordre de création.
    expect(envoyee.lines.map((l) => new Date(l.date).getTime())).toEqual([parisMinuit(ANNEE, 6, 6).getTime(), parisMinuit(ANNEE, 9, 5).getTime()]);
  });

  it('part du plus grand numéro de l\'année, pas du nombre de commandes', async () => {
    const posee = await commande(await compte(), s.lointaine, undefined, { status: 'ACCEPTED', number: `EPI-${ANNEE}-009` });
    const suivante = await commande(await compte(), s.lointaine);

    expect((await accepter(s.lointaine, suivante)).corps.data.number).toBe(`EPI-${ANNEE}-010`);
    await prisma.extraContractOrderLine.deleteMany({ where: { orderId: posee.id } });
    await prisma.extraContractOrder.delete({ where: { id: posee.id } });
  });

  it('donne des numéros distincts à six acceptations simultanées', async () => {
    const avant = await prisma.extraContractOrder.count({ where: { number: { startsWith: `EPI-${ANNEE}-` } } });
    const commandes = [];
    for (let i = 0; i < 6; i += 1) commandes.push(await commande(await compte(), s.lointaine));

    const reponses = await Promise.all(commandes.map((c) => accepter(s.lointaine, c)));
    expect(reponses.map((r) => r.statut)).toEqual([200, 200, 200, 200, 200, 200]);
    const numeros = reponses.map((r) => r.corps.data.number);
    expect(new Set(numeros).size).toBe(6);
    expect(await prisma.extraContractOrder.count({ where: { number: { startsWith: `EPI-${ANNEE}-` } } })).toBe(avant + 6);
  });

  it('refuse une commande dont une livraison est passée, et la laisse en attente', async () => {
    const sienne = await commande(await compte(), s.entamee);

    const { statut, corps } = await accepter(s.entamee, sienne);
    expect(statut).toBe(409);
    expect(corps.error.message).toMatch(/^La livraison du .+ est passée : cette commande ne peut plus être acceptée\. Refusez-la/);

    expect((await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } })).status).toBe('PENDING');
    expect(courriels.sendExtraContractOrderAccepted).not.toHaveBeenCalled();
  });

  it('refuse une commande déjà acceptée, refusée ou retirée, sans rien réécrire', async () => {
    const user = await compte();
    const acceptee = await commande(user, s.lointaine, undefined, { status: 'ACCEPTED', number: `EPI-${ANNEE + 1}-001` });
    const refusee = await commande(user, s.lointaine, undefined, { status: 'REJECTED' });
    const retiree = await commande(user, s.lointaine, undefined, { status: 'WITHDRAWN' });

    expect(await accepter(s.lointaine, acceptee)).toMatchObject({ statut: 409, corps: { error: { message: 'Cette commande est déjà acceptée' } } });
    expect(await accepter(s.lointaine, refusee)).toMatchObject({ statut: 409, corps: { error: { message: 'Cette commande a été refusée' } } });
    expect(await accepter(s.lointaine, retiree)).toMatchObject({ statut: 409, corps: { error: { message: 'L\'adhérent a retiré cette commande' } } });

    expect((await prisma.extraContractOrder.findUnique({ where: { id: acceptee.id } })).number).toBe(`EPI-${ANNEE + 1}-001`);
    expect((await prisma.extraContractOrder.findUnique({ where: { id: retiree.id } })).number).toBeNull();
    expect(courriels.sendExtraContractOrderAccepted).not.toHaveBeenCalled();
  });

  it('ne trouve ni la commande d\'un compte supprimé, ni celle d\'une autre saison', async () => {
    const partie = await compte('MEMBER', { deletedAt: new Date() });
    const sienne = await commande(partie, s.lointaine);
    const ailleurs = await commande(await compte(), s.lointaine);

    expect((await accepter(s.lointaine, sienne)).statut).toBe(404);
    expect((await refuser(s.lointaine, sienne)).statut).toBe(404);
    expect((await accepter(s.entamee, ailleurs)).statut).toBe(404);
    expect((await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } })).status).toBe('PENDING');
  });

  it('ne laisse jamais passer à la fois un retrait de l\'adhérent et une acceptation', async () => {
    const paires = [];
    for (let i = 0; i < 6; i += 1) {
      const user = await compte();
      paires.push({ user, sienne: await commande(user, s.lointaine) });
    }

    const resultats = await Promise.all(paires.map(async ({ user, sienne }) => {
      const [acceptation, retrait] = await Promise.all([
        accepter(s.lointaine, sienne),
        appel('POST', `/extra-contracts/me/orders/${sienne.id}/withdraw`, { cookie: user.cookie }),
      ]);
      const enBase = await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } });
      return { acceptation: acceptation.statut, retrait: retrait.statut, status: enBase.status, number: enBase.number };
    }));

    for (const resultat of resultats) {
      if (resultat.acceptation === 200) {
        expect(resultat).toMatchObject({ retrait: 409, status: 'ACCEPTED' });
        expect(resultat.number).toMatch(new RegExp(`^EPI-${ANNEE}-\\d{3}$`));
      } else {
        expect(resultat).toMatchObject({ acceptation: 409, retrait: 200, status: 'WITHDRAWN', number: null });
      }
    }
  });

  it('refuse une note trop longue', async () => {
    const sienne = await commande(await compte(), s.lointaine);
    const { statut } = await accepter(s.lointaine, sienne, { adminNotes: 'x'.repeat(2001) });

    expect(statut).toBe(400);
    expect((await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } })).status).toBe('PENDING');
  });
});

describe('Refus', () => {
  it('refuse une commande en attente, même passée, écrit au journal et prévient l\'adhérent', async () => {
    const lea = await compte();
    const sienne = await commande(lea, s.entamee);

    const { statut, corps } = await refuser(s.entamee, sienne, { adminNotes: 'Livraison passée' });
    expect(statut).toBe(200);
    expect(corps.data).toMatchObject({ id: sienne.id, status: 'REJECTED', number: null });

    expect(await prisma.extraContractOrder.findUnique({ where: { id: sienne.id } }))
      .toMatchObject({ status: 'REJECTED', number: null, adminNotes: 'Livraison passée', processedBy: admin.id });

    const lignes = await journal('REJECT_EXTRA_CONTRACT_ORDER');
    expect(lignes.at(-1)).toMatchObject({ severity: 'IMPORTANT', targetId: sienne.id, targetLabel: lea.email });

    expect(courriels.sendExtraContractOrderRejected).toHaveBeenCalledTimes(1);
    expect(courriels.sendExtraContractOrderRejected.mock.calls[0][0]).toMatchObject({ id: sienne.id, user: { email: lea.email } });
  });

  it('ne revient pas sur une commande acceptée ni retirée', async () => {
    const user = await compte();
    const acceptee = await commande(user, s.lointaine, undefined, { status: 'ACCEPTED', number: `EPI-${ANNEE + 1}-002` });
    const retiree = await commande(user, s.lointaine, undefined, { status: 'WITHDRAWN' });

    expect(await refuser(s.lointaine, acceptee)).toMatchObject({ statut: 409, corps: { error: { message: 'Cette commande est déjà acceptée' } } });
    expect(await refuser(s.lointaine, retiree)).toMatchObject({ statut: 409, corps: { error: { message: 'L\'adhérent a retiré cette commande' } } });
    expect((await prisma.extraContractOrder.findUnique({ where: { id: acceptee.id } })).status).toBe('ACCEPTED');
    expect(courriels.sendExtraContractOrderRejected).not.toHaveBeenCalled();
  });
});
