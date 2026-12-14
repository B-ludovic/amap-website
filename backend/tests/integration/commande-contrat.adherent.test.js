/* Signature d'un adhérent sur la saison épicerie ouverte, de la route à la base :
   la saison se lit et se commande avec l'accord de l'équipe pour elle, la case
   cochée valide le contrat avec son numéro, ses règlements, le journal et deux
   courriels, seules les livraisons à venir se commandent, le prix est copié sur
   chaque ligne, un prix ou une saison qui a bougé renvoie au formulaire, une
   seule commande vivante par saison, seule une commande d'avant la signature,
   en attente, se retire, et la commande qui compte remonte avec les contrats
   de l'adhérent. L'aperçu rend le contrat rempli sous les mêmes contrôles,
   sans rien écrire. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import extraContractsRoutes from '../../src/routes/extra-contracts.routes.js';
import { parisIsoDay, parisMidnight } from '../../src/utils/parisDate.js';
import { addMonths } from '../../src/utils/extraContractPayments.js';
import { CONTACT_EMAIL } from '../../src/config/association.js';

import { contratDe } from '../helpers/contrats.js';

const courriels = vi.hoisted(() => ({
  sendExtraContractOrderSigned: vi.fn(async () => ({ success: true })),
  sendExtraContractOrderNotice: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({ default: courriels }));
const MARQUE = `commande-adherent-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let serveur;
let base;
let point;
let ferme;
let rang = 0;
const s = {};

// Par défaut, l'équipe a accepté la demande de l'adhérent pour la saison ouverte.
const adherent = async (champs = {}, { accord = true } = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Commande',
      lastName: `Adherent${rang}`,
      role: 'MEMBER',
      emailVerified: true,
      ...champs,
    },
  });
  if (accord) {
    await prisma.extraContractRequest.create({
      data: { userId: user.id, contractId: await contratDe('epicerie'), status: 'APPROVED', seasonId: s.saison.id },
    });
  }
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

// 2 confitures à 4,50 € en mars, 1 miel à 9 € en juin : 18 €, en 2 chèques, le 2e un mois après la livraison de mars.
const commandeValide = (champs = {}) => ({
  seasonId: s.saison.id,
  paymentMethod: 'CHEQUE',
  paymentCount: 2,
  notes: '',
  expectedTotalCents: 1800,
  lines: [
    { productId: s.confiture.id, dateId: s.mars.id, quantity: 2 },
    { productId: s.miel.id, dateId: s.juin.id, quantity: 1 },
  ],
  signed: true,
  ...champs,
});

const commander = (user, body = commandeValide()) => appel('POST', '/extra-contracts/epicerie/orders', { cookie: user.cookie, body });

const unMoisApres = (date) => parisMidnight(addMonths(parisIsoDay(date), 1));

// Une commande d'avant la signature, restée en attente de l'équipe.
const enAttente = (user, champs = {}) => prisma.extraContractOrder.create({
  data: {
    userId: user.id,
    seasonId: s.saison.id,
    paymentCount: 2,
    totalCents: 1800,
    lines: {
      create: [
        { productId: s.confiture.id, dateId: s.mars.id, quantity: 2, unitPriceCents: 450 },
        { productId: s.miel.id, dateId: s.juin.id, quantity: 1, unitPriceCents: 900 },
      ],
    },
    ...champs,
  },
});

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contracts', extraContractsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const ouvertes = await prisma.extraContractSeason.count({ where: { status: 'OPEN' } });
  if (ouvertes) throw new Error('amap_test porte déjà une saison épicerie ouverte : videz-la avant ce test');

  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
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

  const maintenant = Date.now();
  s.saison = await prisma.extraContractSeason.create({
    data: {
      contractId: await contratDe('epicerie'),
      label: `Épicerie ${MARQUE}`,
      producerId: ferme.id,
      maxPaymentCount: 2,
      chequePayee: 'Ferme du test',
      status: 'OPEN',
    },
  });
  const date = (decalage) => prisma.extraContractDate.create({ data: { seasonId: s.saison.id, date: new Date(maintenant + decalage * JOUR) } });
  s.passee = await date(-2);
  s.juin = await date(180);
  s.mars = await date(90);
  const produit = (label, family, prix, position) => prisma.extraContractProduct.create({
    data: { seasonId: s.saison.id, label, family, unitPriceCents: prix, position },
  });
  s.miel = await produit('Miel de test', 'Miels', 900, 1);
  s.confiture = await produit('Confiture de test', 'Confitures', 450, 0);

  s.autre = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `Brouillon ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test' },
  });
  s.autreDate = await prisma.extraContractDate.create({ data: { seasonId: s.autre.id, date: new Date(maintenant + 60 * JOUR) } });
  s.autreProduit = await prisma.extraContractProduct.create({
    data: { seasonId: s.autre.id, label: 'Produit du brouillon', unitPriceCents: 100 },
  });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  const ids = (await prisma.user.findMany({ where: users, select: { id: true } })).map((user) => user.id);
  await prisma.auditLog.deleteMany({ where: { adminId: { in: ids } } });
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: users } });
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

describe('Saison ouverte vue par l\'adhérent', () => {
  it('refuse un visiteur sans session', async () => {
    expect((await appel('GET', '/extra-contracts/epicerie/season')).statut).toBe(401);
    expect((await appel('POST', '/extra-contracts/epicerie/orders', { body: {} })).statut).toBe(401);
    expect((await appel('GET', '/extra-contracts/me/orders')).statut).toBe(401);
  });

  it('annonce la saison ouverte, montre ses seules livraisons à venir et ses produits dans l\'ordre de l\'équipe, rien pour un contrat sans saison', async () => {
    const lea = await adherent();
    const { statut, corps } = await appel('GET', '/extra-contracts/epicerie/season', { cookie: lea.cookie });

    expect(statut).toBe(200);
    expect(corps.data.season).toMatchObject({ id: s.saison.id, maxPaymentCount: 2 });
    expect(corps.data.season).not.toHaveProperty('secondPaymentDate');
    expect(corps.data.season.producer).toEqual({
      name: ferme.name, address: '3 chemin du Test', postalCode: '45300', city: 'Testville', email: ferme.email,
    });
    expect(corps.data.season.dates.map((d) => d.id)).toEqual([s.mars.id, s.juin.id]);
    expect(corps.data.season.products.map((p) => p.id)).toEqual([s.confiture.id, s.miel.id]);

    const contrats = await appel('GET', '/extra-contracts/me', { cookie: lea.cookie });
    expect(contrats.corps.data.map((c) => [c.slug, c.season])).toEqual([
      ['epicerie', { id: s.saison.id, label: s.saison.label }],
      ['oeufs', null],
    ]);

    const oeufs = await appel('GET', '/extra-contracts/oeufs/season', { cookie: lea.cookie });
    expect(oeufs).toMatchObject({ statut: 200, corps: { data: { season: null } } });
    expect((await appel('GET', '/extra-contracts/vin/season', { cookie: lea.cookie })).statut).toBe(404);
  });
});

describe('Envoi d\'une commande', () => {
  it('refuse une adresse non confirmée, puis un tarif solidaire sans nommer le partenaire', async () => {
    const nina = await adherent({ emailVerified: false });
    const nonConfirmee = await commander(nina);
    expect(nonConfirmee).toMatchObject({ statut: 403, corps: { error: { message: 'Confirmez votre adresse email avant de commander.' } } });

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
    const solidaire = await commander(maya);
    expect(solidaire.statut).toBe(403);
    expect(solidaire.corps.error.code).toBe('CONTACT_REQUIRED');
    expect(solidaire.corps.error.message).not.toMatch(/secours|solidaire/i);

    expect(await prisma.extraContractOrder.count({ where: { userId: { in: [nina.id, maya.id] } } })).toBe(0);
  });

  it('valide le contrat à la signature : numéro, prix copiés, lignes par date, 2e règlement un mois après la première livraison', async () => {
    courriels.sendExtraContractOrderSigned.mockClear();
    courriels.sendExtraContractOrderNotice.mockClear();
    const tom = await adherent();
    const avant = Date.now();
    const { statut, corps } = await commander(tom);

    expect(statut).toBe(201);
    expect(corps.data.number).toMatch(/^EPI-\d{4}-\d{3}$/);
    expect(corps.message).toBe(`Contrat validé : n° ${corps.data.number}. Le récapitulatif vous est envoyé par email.`);
    expect(corps.data).toMatchObject({
      status: 'ACCEPTED', paymentMethod: 'CHEQUE', paymentCount: 2, notes: null, totalCents: 1800,
    });
    expect(new Date(corps.data.signedAt).getTime()).toBeGreaterThanOrEqual(avant);
    expect(corps.data.processedAt).toBe(corps.data.signedAt);
    expect(corps.data.lines).toEqual([
      expect.objectContaining({ productId: s.confiture.id, dateId: s.mars.id, label: 'Confiture de test', family: 'Confitures', quantity: 2, unitPriceCents: 450 }),
      expect.objectContaining({ productId: s.miel.id, dateId: s.juin.id, quantity: 1, unitPriceCents: 900 }),
    ]);
    expect(corps.data.payments.map(({ amountCents, status, dueDate }) => ({ amountCents, status, dueDate }))).toEqual([
      { amountCents: 900, status: 'EXPECTED', dueDate: s.mars.date.toISOString() },
      { amountCents: 900, status: 'EXPECTED', dueDate: unMoisApres(s.mars.date).toISOString() },
    ]);
    expect(corps.data).not.toHaveProperty('adminNotes');
    expect(corps.data).not.toHaveProperty('processedBy');
    expect(corps.data).not.toHaveProperty('user');
    expect(Object.keys(corps.data.season).sort()).toEqual(['chequePayee', 'contractId', 'id', 'label']);

    const enBase = await prisma.extraContractOrder.findUnique({ where: { id: corps.data.id }, include: { lines: true, payments: true } });
    expect(enBase).toMatchObject({ status: 'ACCEPTED', number: corps.data.number, processedBy: null });
    expect(enBase.lines.map((l) => l.unitPriceCents).sort()).toEqual([450, 900]);
    expect(enBase.payments.map(({ dateId, dueDate, amountCents }) => ({ dateId, dueDate, amountCents }))
      .sort((a, b) => Number(Boolean(b.dateId)) - Number(Boolean(a.dateId)))).toEqual([
      { dateId: s.mars.id, dueDate: null, amountCents: 900 },
      { dateId: null, dueDate: unMoisApres(s.mars.date), amountCents: 900 },
    ]);

    const journal = await prisma.auditLog.findMany({ where: { adminId: tom.id } });
    expect(journal).toHaveLength(1);
    expect(journal[0]).toMatchObject({
      action: 'SIGN_EXTRA_CONTRACT_ORDER',
      severity: 'IMPORTANT',
      adminEmail: tom.email,
      targetType: 'EXTRA_CONTRACT_ORDER',
      targetId: corps.data.id,
      targetLabel: tom.email,
      details: { number: corps.data.number, seasonId: s.saison.id, totalCents: 1800, paymentMethod: 'CHEQUE' },
    });
    expect(journal[0].details.payments.map((reglement) => reglement.amountCents)).toEqual([900, 900]);

    for (const envoi of [courriels.sendExtraContractOrderSigned, courriels.sendExtraContractOrderNotice]) {
      expect(envoi).toHaveBeenCalledTimes(1);
      expect(envoi.mock.calls[0][0]).toMatchObject({
        id: corps.data.id,
        number: corps.data.number,
        signedAt: new Date(corps.data.signedAt),
        user: { email: tom.email, firstName: 'Commande', lastName: tom.lastName },
        season: { id: s.saison.id, contract: { label: 'Contrat épicerie' }, producer: { name: ferme.name, city: 'Testville' } },
      });
      expect(envoi.mock.calls[0][0].payments.map((reglement) => reglement.dueDate)).toEqual([s.mars.date, unMoisApres(s.mars.date)]);
    }
  });

  it('un contrat validé bloque une seconde signature ; une commande d\'avant la signature, en attente, se retire pour signer', async () => {
    const zoe = await adherent();
    expect((await commander(zoe)).statut).toBe(201);
    expect(await commander(zoe)).toMatchObject({ statut: 409, corps: { error: { message: 'Votre contrat pour cette saison est déjà validé' } } });

    const ana = await adherent();
    const ancienne = await enAttente(ana);
    const bloquee = await commander(ana);
    expect(bloquee.statut).toBe(409);
    expect(bloquee.corps.error.message).toBe('Vous avez déjà une commande en attente pour cette saison : retirez-la pour en envoyer une autre');

    const retrait = await appel('POST', `/extra-contracts/me/orders/${ancienne.id}/withdraw`, { cookie: ana.cookie });
    expect(retrait).toMatchObject({ statut: 200, corps: { message: 'Commande retirée.' } });
    expect((await commander(ana)).statut).toBe(201);
  });

  it('sans la case cochée, rien n\'est écrit, ni journal ni courriel', async () => {
    courriels.sendExtraContractOrderSigned.mockClear();
    courriels.sendExtraContractOrderNotice.mockClear();
    const leo = await adherent();
    const CASE = 'Cochez « J\'ai lu le contrat et je l\'accepte » pour valider votre contrat.';

    for (const signed of [undefined, false, 'true', 1]) {
      expect(await commander(leo, commandeValide({ signed }))).toMatchObject({ statut: 400, corps: { error: { message: CASE } } });
    }
    expect(await prisma.extraContractOrder.count({ where: { userId: leo.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { adminId: leo.id } })).toBe(0);
    expect(courriels.sendExtraContractOrderSigned).not.toHaveBeenCalled();
    expect(courriels.sendExtraContractOrderNotice).not.toHaveBeenCalled();
  });

  it('renvoie au formulaire une livraison passée, un produit d\'une autre saison ou une saison qui n\'est plus ouverte', async () => {
    const eli = await adherent();
    const cas = [
      commandeValide({ lines: [{ productId: s.confiture.id, dateId: s.passee.id, quantity: 1 }], expectedTotalCents: 450 }),
      commandeValide({ lines: [{ productId: s.autreProduit.id, dateId: s.mars.id, quantity: 1 }], expectedTotalCents: 100 }),
      commandeValide({ lines: [{ productId: s.confiture.id, dateId: s.autreDate.id, quantity: 1 }], expectedTotalCents: 450 }),
      commandeValide({ seasonId: s.autre.id }),
      commandeValide({ seasonId: randomUUID() }),
    ];
    for (const body of cas) {
      const { statut, corps } = await commander(eli, body);
      expect(statut).toBe(409);
      expect(corps.error.code).toBe('SEASON_CHANGED');
    }
    const passee = await commander(eli, cas[0]);
    expect(passee.corps.error.message).toMatch(/^La livraison du .+ ne se commande plus/);
    expect(await prisma.extraContractOrder.count({ where: { userId: eli.id } })).toBe(0);
  });

  it('renvoie au formulaire la saison d\'un autre contrat que celui de l\'adresse', async () => {
    const ugo = await adherent();

    const { statut, corps } = await appel('POST', '/extra-contracts/oeufs/orders', { cookie: ugo.cookie, body: commandeValide() });

    expect(statut).toBe(409);
    expect(corps.error.code).toBe('SEASON_CHANGED');
    expect(await prisma.extraContractOrder.count({ where: { userId: ugo.id } })).toBe(0);
  });

  it('refuse les champs invalides : moyen absent ou inconnu, plus de 2 règlements, quantité nulle, ligne en double, aucune ligne', async () => {
    const ana = await adherent();
    const cas = [
      [commandeValide({ paymentMethod: undefined }), 'Moyen de règlement invalide'],
      [commandeValide({ paymentMethod: 'CASH' }), 'Moyen de règlement invalide'],
      [commandeValide({ paymentCount: 3 }), 'Nombre de règlements : 2 maximum'],
      [commandeValide({ paymentCount: 0 }), 'Nombre de règlements : 1 minimum'],
      [commandeValide({ lines: [{ productId: s.miel.id, dateId: s.juin.id, quantity: 0 }], expectedTotalCents: 0 }), null],
      [commandeValide({
        lines: [
          { productId: s.miel.id, dateId: s.juin.id, quantity: 1 },
          { productId: s.miel.id, dateId: s.juin.id, quantity: 2 },
        ],
        expectedTotalCents: 2700,
      }), 'Un produit apparaît deux fois pour la même livraison'],
      [commandeValide({ lines: [] }), 'Choisissez au moins un produit'],
      [commandeValide({ lines: undefined }), 'Choisissez au moins un produit'],
    ];
    for (const [body, message] of cas) {
      const { statut, corps } = await commander(ana, body);
      expect(statut).toBe(400);
      if (message) expect(corps.error.message).toBe(message);
    }
    expect(await prisma.extraContractOrder.count({ where: { userId: ana.id } })).toBe(0);
  });

  it('garde le virement choisi par l\'adhérent', async () => {
    const lou = await adherent();
    const { statut, corps } = await commander(lou, commandeValide({ paymentMethod: 'TRANSFER', paymentCount: 1 }));
    expect(statut).toBe(201);
    expect(corps.data).toMatchObject({ paymentMethod: 'TRANSFER', paymentCount: 1 });
    expect(await prisma.extraContractOrder.findFirst({ where: { userId: lou.id }, select: { paymentMethod: true, paymentCount: true } }))
      .toEqual({ paymentMethod: 'TRANSFER', paymentCount: 1 });
  });

  it('accepte 2 règlements quelle que soit la première livraison commandée, la dernière de la saison comprise', async () => {
    const max = await adherent();
    const juinSeul = { lines: [{ productId: s.miel.id, dateId: s.juin.id, quantity: 1 }], expectedTotalCents: 900 };

    const { statut, corps } = await commander(max, commandeValide(juinSeul));
    expect(statut).toBe(201);
    expect(corps.data).toMatchObject({ paymentCount: 2, totalCents: 900 });
    expect(corps.data.payments.map(({ amountCents, dueDate }) => [amountCents, dueDate])).toEqual([
      [500, s.juin.date.toISOString()],
      [400, unMoisApres(s.juin.date).toISOString()],
    ]);
  });

  it('en 1 fois : un seul règlement du total, à la première livraison commandée', async () => {
    const noe = await adherent();
    const { corps } = await commander(noe, commandeValide({ paymentCount: 1 }));

    expect(corps.data.payments.map(({ amountCents, dueDate }) => [amountCents, dueDate])).toEqual([[1800, s.mars.date.toISOString()]]);
  });

  it('refuse 2 règlements pour une commande trop petite pour être partagée', async () => {
    const eva = await adherent();
    const bonbon = await prisma.extraContractProduct.create({
      data: { seasonId: s.saison.id, label: 'Bonbon de test', unitPriceCents: 100, position: 2 },
    });
    try {
      const refus = await commander(eva, commandeValide({
        lines: [{ productId: bonbon.id, dateId: s.mars.id, quantity: 1 }],
        expectedTotalCents: 100,
      }));
      expect(refus).toMatchObject({ statut: 400, corps: { error: { message: 'Commande trop petite pour un règlement en 2 fois.' } } });
      expect(await prisma.extraContractOrder.count({ where: { userId: eva.id } })).toBe(0);
    } finally {
      await prisma.extraContractProduct.delete({ where: { id: bonbon.id } });
    }
  });

  it('refuse 2 règlements dans une saison réglée en 1 fois', async () => {
    const ines = await adherent();
    await prisma.extraContractSeason.update({ where: { id: s.saison.id }, data: { maxPaymentCount: 1 } });
    try {
      const refus = await commander(ines);
      expect(refus).toMatchObject({ statut: 400, corps: { error: { message: 'Règlement en 1 fois au plus' } } });
    } finally {
      await prisma.extraContractSeason.update({ where: { id: s.saison.id }, data: { maxPaymentCount: 2 } });
    }
  });

  it('renvoie au formulaire si le prix a changé depuis son ouverture, sans toucher une commande déjà envoyée', async () => {
    const ugo = await adherent();
    const avant = await commander(ugo);
    expect(avant.statut).toBe(201);

    const ivy = await adherent();
    await prisma.extraContractProduct.update({ where: { id: s.miel.id }, data: { unitPriceCents: 950 } });
    try {
      const perime = await commander(ivy);
      expect(perime.statut).toBe(409);
      expect(perime.corps.error).toMatchObject({ code: 'SEASON_CHANGED', message: 'Les prix ont changé depuis l\'ouverture du formulaire : vérifiez votre commande' });

      const relu = await commander(ivy, commandeValide({ expectedTotalCents: 1850 }));
      expect(relu.statut).toBe(201);
      expect(relu.corps.data.totalCents).toBe(1850);

      const ancienne = await prisma.extraContractOrder.findUnique({ where: { id: avant.corps.data.id }, include: { lines: true } });
      expect(ancienne.totalCents).toBe(1800);
      expect(ancienne.lines.find((l) => l.productId === s.miel.id).unitPriceCents).toBe(900);
    } finally {
      await prisma.extraContractProduct.update({ where: { id: s.miel.id }, data: { unitPriceCents: 900 } });
    }
  });

  it('ne laisse passer qu\'un envoi sur six simultanés', async () => {
    const max = await adherent();
    const statuts = (await Promise.all(Array.from({ length: 6 }, () => commander(max)))).map((r) => r.statut).sort();
    expect(statuts).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await prisma.extraContractOrder.count({ where: { userId: max.id } })).toBe(1);
  });
});

describe('Mes commandes et leur retrait', () => {
  it('liste ses seules commandes, la plus récente d\'abord', async () => {
    const ines = await adherent();
    const intrus = await adherent();
    const premiere = await enAttente(ines, { createdAt: new Date(Date.now() - JOUR) });
    await appel('POST', `/extra-contracts/me/orders/${premiere.id}/withdraw`, { cookie: ines.cookie });
    const seconde = await commander(ines);
    await commander(intrus);

    const { statut, corps } = await appel('GET', '/extra-contracts/me/orders', { cookie: ines.cookie });
    expect(statut).toBe(200);
    expect(corps.data.map((c) => [c.id, c.status])).toEqual([
      [seconde.corps.data.id, 'ACCEPTED'],
      [premiere.id, 'WITHDRAWN'],
    ]);
    expect(corps.data[0].season).toMatchObject({ id: s.saison.id, contractId: await contratDe('epicerie') });
  });

  it('retire une seule fois, refuse un contrat validé ou une commande refusée, ignore celle d\'un autre', async () => {
    const jade = await adherent();
    const autre = await adherent();
    const { id } = await enAttente(jade);
    const retirer = (user, cible = id) => appel('POST', `/extra-contracts/me/orders/${cible}/withdraw`, { cookie: user.cookie });

    expect((await retirer(autre)).statut).toBe(404);
    expect((await retirer(jade, 'inexistante')).statut).toBe(404);

    expect((await retirer(jade)).statut).toBe(200);
    expect(await retirer(jade)).toMatchObject({ statut: 200, corps: { message: 'Commande déjà retirée.' } });

    await prisma.extraContractOrder.update({ where: { id }, data: { status: 'ACCEPTED' } });
    expect(await retirer(jade)).toMatchObject({
      statut: 409,
      corps: { error: { message: `Votre contrat est validé : pour le modifier, écrivez-nous à ${CONTACT_EMAIL}.` } },
    });

    await prisma.extraContractOrder.update({ where: { id }, data: { status: 'REJECTED' } });
    expect((await retirer(jade)).statut).toBe(409);
    expect((await prisma.extraContractOrder.findUnique({ where: { id } })).status).toBe('REJECTED');
  });

  it('le contrat ne se télécharge qu\'une fois validé', async () => {
    const remi = await adherent();
    const { id } = await enAttente(remi);

    expect(await appel('GET', `/extra-contracts/me/orders/${id}/contract`, { cookie: remi.cookie })).toMatchObject({
      statut: 409,
      corps: { error: { message: 'Le contrat se télécharge une fois validé.' } },
    });
  });
});

describe('La commande qui compte, lue avec les contrats de l\'adhérent', () => {
  const maCommande = async (user, slug) => {
    const { corps } = await appel('GET', '/extra-contracts/me', { cookie: user.cookie });
    return corps.data.find((contrat) => contrat.slug === slug).myOrder;
  };

  it('saison ouverte : montre la commande en attente avec son détail, plus rien une fois retirée, le contrat signé, puis refusé', async () => {
    const lou = await adherent();
    const ancienne = await enAttente(lou);

    const attente = await maCommande(lou, 'epicerie');
    expect(attente).toMatchObject({ id: ancienne.id, status: 'PENDING', totalCents: 1800, season: { id: s.saison.id } });
    expect(attente.lines.map((l) => [l.label, l.family, l.date, l.quantity])).toEqual([
      ['Confiture de test', 'Confitures', s.mars.date.toISOString(), 2],
      ['Miel de test', 'Miels', s.juin.date.toISOString(), 1],
    ]);

    await appel('POST', `/extra-contracts/me/orders/${ancienne.id}/withdraw`, { cookie: lou.cookie });
    expect(await maCommande(lou, 'epicerie')).toBeNull();

    const signee = await commander(lou);
    expect(await maCommande(lou, 'epicerie')).toMatchObject({ id: signee.corps.data.id, status: 'ACCEPTED', number: signee.corps.data.number });
    await prisma.extraContractOrder.update({ where: { id: signee.corps.data.id }, data: { status: 'REJECTED' } });
    expect(await maCommande(lou, 'epicerie')).toMatchObject({ id: signee.corps.data.id, status: 'REJECTED' });
  });

  it('ne montre une commande que sur son contrat', async () => {
    const zoe = await adherent();
    const envoi = await commander(zoe);

    expect(await maCommande(zoe, 'epicerie')).toMatchObject({ id: envoi.corps.data.id });
    expect(await maCommande(zoe, 'oeufs')).toBeNull();
  });

  it('sans saison ouverte : seule la dernière commande acceptée dont une livraison reste à venir, celle du jour comprise', async () => {
    const theo = await adherent();
    const aujourdHui = parisMidnight(parisIsoDay());
    const saisonFermee = async (nom, jours) => {
      const saison = await prisma.extraContractSeason.create({
        data: { contractId: await contratDe('oeufs'), label: `${nom} ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test', status: 'CLOSED' },
      });
      const dates = await Promise.all(jours.map((jour) => prisma.extraContractDate.create({ data: { seasonId: saison.id, date: jour } })));
      const produit = await prisma.extraContractProduct.create({ data: { seasonId: saison.id, label: `Œufs ${nom}`, unitPriceCents: 300 } });
      return { saison, dates, produit };
    };
    const commandeEn = (sc, status, createdAt) => prisma.extraContractOrder.create({
      data: {
        userId: theo.id,
        seasonId: sc.saison.id,
        status,
        paymentCount: 1,
        totalCents: 300 * sc.dates.length,
        createdAt,
        lines: { create: sc.dates.map((d) => ({ productId: sc.produit.id, dateId: d.id, quantity: 1, unitPriceCents: 300 })) },
      },
    });

    const finie = await saisonFermee('Finie', [new Date(aujourdHui.getTime() - 30 * JOUR), new Date(aujourdHui.getTime() - 1)]);
    const enCours = await saisonFermee('En cours', [new Date(aujourdHui.getTime() - 7 * JOUR), aujourdHui]);
    const suivante = await saisonFermee('Suivante', [new Date(aujourdHui.getTime() + 30 * JOUR)]);

    const tot = new Date(Date.now() - 3 * JOUR);
    await commandeEn(finie, 'ACCEPTED', new Date(Date.now() - JOUR));
    expect(await maCommande(theo, 'oeufs')).toBeNull();

    const acceptee = await commandeEn(enCours, 'ACCEPTED', tot);
    await commandeEn(suivante, 'PENDING', new Date(tot.getTime() + 1000));
    await commandeEn(suivante, 'REJECTED', new Date(tot.getTime() + 2000));
    expect(await maCommande(theo, 'oeufs')).toMatchObject({ id: acceptee.id, status: 'ACCEPTED', season: { id: enCours.saison.id } });

    const plusRecente = await commandeEn(suivante, 'ACCEPTED', new Date(tot.getTime() + 3000));
    expect((await maCommande(theo, 'oeufs')).id).toBe(plusRecente.id);
  });

  it('donne les règlements d\'une commande acceptée dans l\'ordre du contrat, sans rien de l\'équipe', async () => {
    const mia = await adherent();
    const { id } = await enAttente(mia, { paymentMethod: 'TRANSFER' });
    expect((await maCommande(mia, 'epicerie')).payments).toEqual([]);

    await prisma.extraContractOrder.update({ where: { id }, data: { status: 'ACCEPTED', number: `EPI-${MARQUE}` } });
    const echeance = new Date(s.mars.date.getTime() + 40 * JOUR);
    await prisma.extraContractPayment.create({ data: { orderId: id, dueDate: echeance, amountCents: 800, reminderSentAt: new Date() } });
    await prisma.extraContractPayment.create({
      data: { orderId: id, dateId: s.mars.id, amountCents: 1000, status: 'RECEIVED', receivedAt: new Date(), checkNumber: '1234567' },
    });

    expect((await maCommande(mia, 'epicerie')).payments.map(({ id: _id, ...reglement }) => reglement)).toEqual([
      { amountCents: 1000, status: 'RECEIVED', dueDate: s.mars.date.toISOString() },
      { amountCents: 800, status: 'EXPECTED', dueDate: echeance.toISOString() },
    ]);
  });

  it('dit le contrat payé quand chaque règlement est en main ou remis, en attente dès qu\'un est rejeté ou rendu', async () => {
    const noe = await adherent();
    const signee = await commander(noe);
    expect(signee.corps.data.paid).toBe(false);
    expect(await maCommande(noe, 'epicerie')).toMatchObject({ status: 'ACCEPTED', paid: false });

    const [premier, second] = await prisma.extraContractPayment.findMany({ where: { orderId: signee.corps.data.id }, orderBy: { amountCents: 'desc' } });
    const pointer = (reglement, status) => prisma.extraContractPayment.update({ where: { id: reglement.id }, data: { status } });

    await pointer(premier, 'REMITTED');
    expect((await maCommande(noe, 'epicerie')).paid).toBe(false);
    await pointer(second, 'RECEIVED');
    expect((await maCommande(noe, 'epicerie')).paid).toBe(true);
    await pointer(premier, 'FAILED');
    expect((await maCommande(noe, 'epicerie')).paid).toBe(false);
    await pointer(premier, 'RETURNED');
    expect((await maCommande(noe, 'epicerie')).paid).toBe(false);
  });

  it('ne dit jamais payée une commande d\'avant la signature, même avec ses règlements réglés', async () => {
    const ines = await adherent();
    const { id } = await enAttente(ines, { paymentCount: 1 });
    await prisma.extraContractPayment.create({ data: { orderId: id, dateId: s.mars.id, amountCents: 1800, status: 'REMITTED' } });

    expect(await maCommande(ines, 'epicerie')).toMatchObject({ id, status: 'PENDING', paid: false });
  });
});

describe('Accord de l\'équipe pour la saison', () => {
  const SANS_ACCORD = 'Ce contrat se remplit une fois votre demande acceptée par l\'équipe.';
  const lire = (user, slug = 'epicerie') => appel('GET', `/extra-contracts/${slug}/season`, { cookie: user.cookie });

  it('sans accord, la saison ne se lit pas et la commande est refusée sans rien écrire ; sans saison ouverte, rien à refuser', async () => {
    const sans = await adherent({}, { accord: false });

    const lecture = await lire(sans);
    expect(lecture).toMatchObject({ statut: 403, corps: { error: { code: 'REQUEST_REQUIRED', message: SANS_ACCORD } } });

    const envoi = await commander(sans);
    expect(envoi).toMatchObject({ statut: 403, corps: { error: { code: 'REQUEST_REQUIRED', message: SANS_ACCORD } } });
    expect(await prisma.extraContractOrder.count({ where: { userId: sans.id } })).toBe(0);

    expect(await lire(sans, 'oeufs')).toMatchObject({ statut: 200, corps: { data: { season: null } } });
  });

  it('une demande en attente, à l\'étude, refusée, ou acceptée pour une autre saison n\'ouvre rien', async () => {
    const cas = [
      { status: 'PENDING' },
      { status: 'IN_PROGRESS' },
      { status: 'REJECTED' },
      { status: 'REJECTED', seasonId: s.saison.id },
      { status: 'APPROVED', seasonId: s.autre.id },
      { status: 'APPROVED', seasonId: null },
    ];
    for (const champs of cas) {
      const user = await adherent({}, { accord: false });
      await prisma.extraContractRequest.create({ data: { userId: user.id, contractId: await contratDe('epicerie'), ...champs } });

      expect((await lire(user)).statut).toBe(403);
      expect((await commander(user)).statut).toBe(403);
    }
  });

  it('un accord sur un autre contrat n\'ouvre pas celui-ci', async () => {
    const user = await adherent({}, { accord: false });
    await prisma.extraContractRequest.create({
      data: { userId: user.id, contractId: await contratDe('oeufs'), status: 'APPROVED', seasonId: s.saison.id },
    });

    expect((await lire(user)).statut).toBe(403);
    expect((await commander(user)).statut).toBe(403);
  });

  it('une commande en cours sur la saison suffit à la lire, pas à en envoyer une autre', async () => {
    const ancien = await adherent({}, { accord: false });
    await prisma.extraContractOrder.create({
      data: {
        userId: ancien.id,
        seasonId: s.saison.id,
        status: 'ACCEPTED',
        paymentCount: 1,
        totalCents: 450,
        lines: { create: [{ productId: s.confiture.id, dateId: s.mars.id, quantity: 1, unitPriceCents: 450 }] },
      },
    });

    expect((await lire(ancien)).statut).toBe(200);
    expect((await commander(ancien)).statut).toBe(403);

    await prisma.extraContractOrder.updateMany({ where: { userId: ancien.id }, data: { status: 'WITHDRAWN' } });
    expect((await lire(ancien)).statut).toBe(403);
  });
});

describe('Aperçu du contrat rempli, avant la case', () => {
  const apercu = (user, body = commandeValide({ signed: undefined }), slug = 'epicerie') => appel('POST', `/extra-contracts/${slug}/orders/preview`, { cookie: user.cookie, body });
  const rienEcrit = async (user) => {
    expect(await prisma.extraContractOrder.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { adminId: user.id } })).toBe(0);
  };

  it('refuse un visiteur sans session', async () => {
    expect((await appel('POST', '/extra-contracts/epicerie/orders/preview', { body: commandeValide() })).statut).toBe(401);
  });

  it('rend le gabarit de la cliente rempli au prix du jour, sans numéro ni date, et n\'écrit rien', async () => {
    courriels.sendExtraContractOrderSigned.mockClear();
    courriels.sendExtraContractOrderNotice.mockClear();
    const ida = await adherent({ phone: '0612345678', address: '4 rue du Test 92140 Clamart' });

    const { statut, corps } = await apercu(ida, commandeValide({ signed: undefined, notes: 'Sans sucre ajouté' }));

    expect(statut).toBe(200);
    const html = corps.data.html.replace(/\s+/g, ' ');
    expect(html).toContain('CONTRAT D\'ENGAGEMENT');
    expect(html).toContain(ferme.name);
    expect(html).toContain(`Commande ${ida.lastName}`);
    expect(html).toContain('4 rue du Test 92140 Clamart');
    expect(html).toContain('Confiture de test');
    expect(html).toContain('Miel de test');
    expect(html).toContain('« Ferme du test »');
    expect(html).toContain('<span class="checkbox checked"></span>2 chèques');
    expect(html).toContain('18,00');
    expect(html).toContain('Précisions :</strong> Sans sucre ajouté');
    expect(html).toMatch(/N° de contrat<\/span>\s*<span class="form-line"><\/span>/);
    expect(html).toMatch(/Fait à<\/span>\s*<span class="signature-field"><\/span>\s*<span>, le<\/span>\s*<span class="signature-field"><\/span>/);

    await rienEcrit(ida);
    expect(courriels.sendExtraContractOrderSigned).not.toHaveBeenCalled();
    expect(courriels.sendExtraContractOrderNotice).not.toHaveBeenCalled();
  });

  it('échappe les précisions de l\'adhérent', async () => {
    const eve = await adherent();
    const { corps } = await apercu(eve, commandeValide({ signed: undefined, notes: '<img src=x onerror=alert(1)>' }));
    expect(corps.data.html).toContain('&lt;img src&#x3D;x onerror&#x3D;alert(1)&gt;');
    expect(corps.data.html).not.toContain('<img src=x');
  });

  it('refuse ce que la signature refuserait, sans rien écrire', async () => {
    const sans = await adherent({}, { accord: false });
    expect(await apercu(sans)).toMatchObject({ statut: 403, corps: { error: { code: 'REQUEST_REQUIRED' } } });
    await rienEcrit(sans);

    const max = await adherent();
    const cas = [
      [commandeValide({ signed: undefined, expectedTotalCents: 1700 }), 409, 'SEASON_CHANGED'],
      [commandeValide({ signed: undefined, lines: [{ productId: s.confiture.id, dateId: s.passee.id, quantity: 1 }], expectedTotalCents: 450 }), 409, 'SEASON_CHANGED'],
      [commandeValide({ signed: undefined, seasonId: s.autre.id }), 409, 'SEASON_CHANGED'],
      [commandeValide({ signed: undefined, lines: [] }), 400, undefined],
      [commandeValide({ signed: undefined, paymentMethod: 'CASH' }), 400, undefined],
    ];
    for (const [body, attendu, code] of cas) {
      const { statut, corps } = await apercu(max, body);
      expect(statut).toBe(attendu);
      expect(corps.error.code).toBe(code);
    }
    expect((await apercu(max, commandeValide({ signed: undefined }), 'oeufs')).statut).toBe(409);
    await rienEcrit(max);

    const nina = await adherent();
    await enAttente(nina);
    const bloquee = await apercu(nina);
    expect(bloquee.statut).toBe(409);
    expect(bloquee.corps.error.message).toBe('Vous avez déjà une commande en attente pour cette saison : retirez-la pour en envoyer une autre');

    const non = await adherent({ emailVerified: false });
    expect((await apercu(non)).statut).toBe(403);
  });

  it('ne demande pas la case : l\'aperçu vient avant elle', async () => {
    const lia = await adherent();
    for (const signed of [undefined, false, true]) {
      expect((await apercu(lia, commandeValide({ signed }))).statut).toBe(200);
    }
    await rienEcrit(lia);
  });
});
