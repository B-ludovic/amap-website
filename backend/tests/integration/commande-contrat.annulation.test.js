/* L'équipe annule un contrat signé, de la route à la base : mot de passe de la
   session, refus au journal ; seul un contrat validé s'annule, une seule fois
   même sous deux clics ; les règlements attendus passent annulés, ceux en main,
   remis, reçus ou rejetés restent tels quels ; l'accord de la saison tombe ;
   une ligne au journal et un courriel à l'adhérent ; la remise groupée laisse
   les chèques d'un contrat annulé ; un règlement annulé se corrige encore avec
   le mot de passe ; la carte de l'adhérent le dit, saison ouverte. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';

const courriels = vi.hoisted(() => ({
  sendExtraContractOrderCancelled: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({ default: courriels }));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const extraContractsRoutes = (await import('../../src/routes/extra-contracts.routes.js')).default;

const MARQUE = `annulation-${randomUUID()}`;
const COURT = MARQUE.slice(-6).toUpperCase();
const MOT_DE_PASSE = 'tresorier-du-test';
const REFUS = 'Mot de passe incorrect : le contrat n\'a pas été annulé';

let serveur;
let base;
let ferme;
let contrat;
let admin;
let rang = 0;
const s = {};

const compte = async (role = 'MEMBER', champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: await bcrypt.hash(MOT_DE_PASSE, 4),
      firstName: 'Annulation',
      lastName: `Test${rang}`,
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

const annuler = (saison, commande, body = { password: MOT_DE_PASSE }, cookie = admin.cookie) => appel(
  'POST', `/extra-contract-seasons/${saison.id}/orders/${commande.id}/cancel`, { cookie, body },
);

const journal = (action, champ, valeur) => prisma.auditLog.findMany({
  where: { adminId: admin.id, action, details: { path: [champ], equals: valeur } },
  orderBy: { createdAt: 'asc' },
});

const relire = (commande) => prisma.extraContractOrder.findUnique({
  where: { id: commande.id },
  include: { payments: { orderBy: { amountCents: 'asc' } } },
});

const saison = async (label, status = 'CLOSED') => {
  const creee = await prisma.extraContractSeason.create({
    data: { contractId: contrat.id, label: `${label} ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status },
  });
  const date = await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: new Date(Date.UTC(2094, 5, 1, 22)) } });
  const produit = await prisma.extraContractProduct.create({
    data: { seasonId: creee.id, family: 'Confitures', label: 'Confiture de test', unitPriceCents: 450 },
  });
  return { ...creee, date, produit };
};

/* Un contrat signé, ses règlements dans les états voulus (montants croissants
   pour les relire dans l'ordre), et l'accord de sa saison. */
const signe = async (sais, { statuts = ['EXPECTED'], paymentMethod = 'CHEQUE', status = 'ACCEPTED', user = null, accord = true } = {}) => {
  const adherent = user ?? await compte();
  const maintenant = new Date();
  const commande = await prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: sais.id,
      status,
      number: status === 'ACCEPTED' ? `ANN-${COURT}-${rang}` : null,
      paymentCount: statuts.length,
      paymentMethod,
      totalCents: 900,
      processedAt: status === 'ACCEPTED' ? maintenant : null,
      signedAt: status === 'ACCEPTED' ? maintenant : null,
      lines: { create: [{ productId: sais.produit.id, dateId: sais.date.id, quantity: 2, unitPriceCents: 450 }] },
    },
  });
  for (const [index, statut] of statuts.entries()) {
    await prisma.extraContractPayment.create({
      data: {
        orderId: commande.id,
        amountCents: 100 * (index + 1),
        status: statut,
        ...(index === 0 ? { dateId: sais.date.id } : { dueDate: new Date(Date.UTC(2094, 6, 1, 22)) }),
        ...(['RECEIVED', 'REMITTED'].includes(statut) && { receivedAt: new Date(Date.UTC(2026, 11, 1, 9)) }),
        ...(statut === 'REMITTED' && { remittedAt: new Date(Date.UTC(2026, 11, 2, 9)) }),
      },
    });
  }
  if (accord) {
    await prisma.extraContractRequest.create({
      data: { userId: adherent.id, contractId: contrat.id, seasonId: sais.id, status: 'APPROVED', processedAt: maintenant },
    });
  }
  return { adherent, commande };
};

const demandeDe = (adherent) => prisma.extraContractRequest.findUnique({
  where: { userId_contractId: { userId: adherent.id, contractId: contrat.id } },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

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
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  contrat = await prisma.extraContract.create({
    data: {
      label: `Contrat ${MARQUE}`,
      productLabel: 'produits de test',
      slug: `annulation-${COURT.toLowerCase()}`,
      numberPrefix: `A${COURT}`,
      producerId: ferme.id,
      isVisible: true,
    },
  });
  s.une = await saison('Épicerie annulée');
  s.autre = await saison('Épicerie voisine');
});

beforeEach(() => {
  courriels.sendExtraContractOrderCancelled.mockClear();
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: users } });
  await prisma.extraContractRequest.deleteMany({ where: { user: users } });
  if (contrat) {
    await prisma.extraContractSeason.deleteMany({ where: { contractId: contrat.id } });
    await prisma.extraContract.delete({ where: { id: contrat.id } });
  }
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('Qui peut annuler, et quoi', () => {
  it('reste fermé à un adhérent', async () => {
    const { adherent, commande } = await signe(s.une);
    expect((await annuler(s.une, commande, {}, adherent.cookie)).statut).toBe(403);
    expect((await relire(commande)).status).toBe('ACCEPTED');
  });

  it('introuvable par une autre saison, ou sous un compte supprimé', async () => {
    const { commande } = await signe(s.une);
    expect(await annuler(s.autre, commande, {})).toMatchObject({ statut: 404, corps: { error: { message: 'Commande introuvable' } } });

    const supprime = await compte('MEMBER', { deletedAt: new Date() });
    const { commande: orpheline } = await signe(s.une, { user: supprime });
    expect((await annuler(s.une, orpheline, {})).statut).toBe(404);
    expect((await relire(orpheline)).status).toBe('ACCEPTED');
  });

  it('seul un contrat validé s\'annule : une commande d\'avant la signature, refusée ou retirée, non, avant tout mot de passe', async () => {
    for (const status of ['PENDING', 'REJECTED', 'WITHDRAWN']) {
      const { commande } = await signe(s.une, { status, statuts: [], accord: false });
      expect(await annuler(s.une, commande, {})).toMatchObject({ statut: 409, corps: { error: { message: 'Seul un contrat validé s\'annule' } } });
      expect((await relire(commande)).status).toBe(status);
      expect(await journal('FAILED_EXTRA_CONTRACT_ORDER_REAUTH', 'orderId', commande.id)).toHaveLength(0);
    }
  });
});

describe('Mot de passe', () => {
  it('absent ou faux : rien ne change, le refus est au journal', async () => {
    const { adherent, commande } = await signe(s.une);

    for (const body of [{}, { password: 'pas-le-bon' }]) {
      expect(await annuler(s.une, commande, body)).toMatchObject({ statut: 403, corps: { error: { message: REFUS } } });
    }

    const apres = await relire(commande);
    expect(apres).toMatchObject({ status: 'ACCEPTED', cancelledAt: null });
    expect(apres.payments.map((reglement) => reglement.status)).toEqual(['EXPECTED']);
    expect((await demandeDe(adherent)).status).toBe('APPROVED');
    expect(await journal('FAILED_EXTRA_CONTRACT_ORDER_REAUTH', 'orderId', commande.id)).toHaveLength(2);
    expect(await journal('CANCEL_EXTRA_CONTRACT_ORDER', 'number', commande.number)).toHaveLength(0);
    expect(courriels.sendExtraContractOrderCancelled).not.toHaveBeenCalled();
  });
});

describe('Annulation', () => {
  it('chèques : l\'attendu passe annulé, en main, remis et rejeté restent tels quels, avec leurs dates', async () => {
    const { adherent, commande } = await signe(s.une, { statuts: ['RECEIVED', 'EXPECTED', 'REMITTED', 'FAILED'] });
    const avant = await relire(commande);

    const reponse = await annuler(s.une, commande);
    expect(reponse).toMatchObject({
      statut: 200,
      corps: { success: true, message: `Contrat annulé : n° ${commande.number}.`, data: { id: commande.id, status: 'CANCELLED', number: commande.number } },
    });

    const apres = await relire(commande);
    expect(apres.status).toBe('CANCELLED');
    expect(apres.cancelledAt).toBeInstanceOf(Date);
    expect(apres.processedAt).toEqual(avant.processedAt);
    expect(apres.signedAt).toEqual(avant.signedAt);
    expect(apres.number).toBe(commande.number);
    expect(apres.payments.map(({ status, receivedAt, remittedAt }) => ({ status, receivedAt, remittedAt })))
      .toEqual(avant.payments.map(({ status, receivedAt, remittedAt }) => ({ status: status === 'EXPECTED' ? 'CANCELLED' : status, receivedAt, remittedAt })));

    const demande = await demandeDe(adherent);
    expect(demande).toMatchObject({ status: 'REJECTED', processedBy: admin.id, seasonId: s.une.id });
  });

  it('virements : l\'attendu passe annulé, le reçu reste reçu', async () => {
    const { commande } = await signe(s.une, { paymentMethod: 'TRANSFER', statuts: ['RECEIVED', 'EXPECTED'] });
    expect((await annuler(s.une, commande)).statut).toBe(200);
    expect((await relire(commande)).payments.map((reglement) => reglement.status)).toEqual(['RECEIVED', 'CANCELLED']);
  });

  it('une ligne au journal, critique, avec ce qui est annulé, ce qui reste et l\'accord tombé', async () => {
    const { adherent, commande } = await signe(s.une, { statuts: ['RECEIVED', 'EXPECTED'] });
    await annuler(s.une, commande);
    const [premier, second] = (await relire(commande)).payments;

    const [ligne] = await journal('CANCEL_EXTRA_CONTRACT_ORDER', 'number', commande.number);
    expect(ligne).toMatchObject({
      severity: 'CRITICAL',
      targetType: 'EXTRA_CONTRACT_ORDER',
      targetId: commande.id,
      details: {
        number: commande.number,
        seasonId: s.une.id,
        totalCents: 900,
        cancelledPayments: [{ id: second.id, amountCents: 200 }],
        keptPayments: [{ id: premier.id, amountCents: 100, status: 'RECEIVED' }],
        requestRejected: true,
      },
    });
    expect(JSON.stringify(ligne.details)).not.toContain(adherent.email);
    expect(JSON.stringify(ligne.details)).not.toContain(MOT_DE_PASSE);
  });

  it('un courriel à l\'adhérent, avec le contrat annulé, sans motif', async () => {
    const { adherent, commande } = await signe(s.une);
    await annuler(s.une, commande);

    expect(courriels.sendExtraContractOrderCancelled).toHaveBeenCalledTimes(1);
    expect(courriels.sendExtraContractOrderCancelled.mock.calls[0][0]).toMatchObject({
      id: commande.id,
      number: commande.number,
      status: 'CANCELLED',
      paid: false,
      user: { email: adherent.email, firstName: adherent.firstName },
      season: { label: s.une.label, contract: { label: contrat.label } },
    });
  });

  it('l\'accord d\'un autre adhérent sur la saison, ou le sien sur une autre saison, ne tombe pas', async () => {
    const voisin = await signe(s.une);
    const { adherent, commande } = await signe(s.une, { accord: false });
    await prisma.extraContractRequest.create({
      data: { userId: adherent.id, contractId: contrat.id, seasonId: s.autre.id, status: 'APPROVED', processedAt: new Date() },
    });

    expect((await annuler(s.une, commande)).statut).toBe(200);
    expect((await demandeDe(voisin.adherent)).status).toBe('APPROVED');
    expect(await demandeDe(adherent)).toMatchObject({ status: 'APPROVED', seasonId: s.autre.id });
    const [ligne] = await journal('CANCEL_EXTRA_CONTRACT_ORDER', 'number', commande.number);
    expect(ligne.details.requestRejected).toBe(false);
  });

  it('déjà annulé : un second essai est refusé, sans courriel ni journal de plus', async () => {
    const { commande } = await signe(s.une);
    expect((await annuler(s.une, commande)).statut).toBe(200);
    expect(await annuler(s.une, commande)).toMatchObject({ statut: 409, corps: { error: { message: 'Ce contrat est déjà annulé' } } });
    expect(courriels.sendExtraContractOrderCancelled).toHaveBeenCalledTimes(1);
    expect(await journal('CANCEL_EXTRA_CONTRACT_ORDER', 'number', commande.number)).toHaveLength(1);
  });

  it('deux annulations au même instant : une seule passe', async () => {
    const { commande } = await signe(s.une, { statuts: ['EXPECTED', 'EXPECTED'] });
    const reponses = await Promise.all([annuler(s.une, commande), annuler(s.une, commande)]);

    expect(reponses.map((reponse) => reponse.statut).sort()).toEqual([200, 409]);
    expect(courriels.sendExtraContractOrderCancelled).toHaveBeenCalledTimes(1);
    expect(await journal('CANCEL_EXTRA_CONTRACT_ORDER', 'number', commande.number)).toHaveLength(1);
    expect((await relire(commande)).payments.map((reglement) => reglement.status)).toEqual(['CANCELLED', 'CANCELLED']);
  });
});

describe('Après l\'annulation', () => {
  it('la liste de la saison la dit annulée, à sa date, jamais payée', async () => {
    const { commande } = await signe(s.autre, { statuts: ['RECEIVED'] });
    await prisma.extraContractPayment.updateMany({ where: { orderId: commande.id }, data: { status: 'REMITTED' } });
    await annuler(s.autre, commande);

    const { corps } = await appel('GET', `/extra-contract-seasons/${s.autre.id}/orders`);
    const lue = corps.data.orders.find((commandeLue) => commandeLue.id === commande.id);
    expect(lue).toMatchObject({ status: 'CANCELLED', paid: false });
    expect(new Date(lue.cancelledAt)).toEqual((await relire(commande)).cancelledAt);
  });

  it('la trésorerie porte le statut du contrat de chaque règlement', async () => {
    const { commande } = await signe(s.une);
    await annuler(s.une, commande);
    const { corps } = await appel('GET', '/extra-contract-seasons/payments');
    const lu = corps.data.payments.find((reglement) => reglement.orderId === commande.id);
    expect(lu).toMatchObject({ status: 'CANCELLED', orderStatus: 'CANCELLED' });
  });

  it('la remise groupée laisse les chèques en main d\'un contrat annulé', async () => {
    const remise = await saison('Épicerie remise');
    const { commande: validee } = await signe(remise, { statuts: ['RECEIVED'] });
    const { commande: annulee } = await signe(remise, { statuts: ['RECEIVED'] });
    await annuler(remise, annulee);

    expect((await appel('POST', `/extra-contract-seasons/${remise.id}/payments/remit`)).statut).toBe(200);
    expect((await relire(validee)).payments[0].status).toBe('REMITTED');
    expect((await relire(annulee)).payments[0].status).toBe('RECEIVED');
  });

  it('un règlement annulé se corrige encore, avec le mot de passe, mais ne se pose jamais à la main', async () => {
    const { commande } = await signe(s.une);
    await annuler(s.une, commande);
    const [reglement] = (await relire(commande)).payments;
    const chemin = `/extra-contract-seasons/${s.une.id}/orders/${commande.id}/payments/${reglement.id}`;

    expect((await appel('PATCH', chemin, { body: { status: 'RECEIVED' } })).statut).toBe(403);
    expect((await appel('PATCH', chemin, { body: { status: 'RECEIVED', password: MOT_DE_PASSE } })).statut).toBe(200);
    expect((await relire(commande)).payments[0].status).toBe('RECEIVED');
    expect((await appel('PATCH', chemin, { body: { status: 'CANCELLED' } })).statut).toBe(400);
    expect((await relire(commande)).payments[0].status).toBe('RECEIVED');
  });
});

describe('Côté adhérent, saison ouverte', () => {
  it('la carte rend le contrat annulé et la demande refusée ; le formulaire reste fermé faute d\'accord', async () => {
    const ouverte = await saison('Épicerie ouverte', 'OPEN');
    const { adherent, commande } = await signe(ouverte);
    await annuler(ouverte, commande);

    const { corps } = await appel('GET', '/extra-contracts/me', { cookie: adherent.cookie });
    const carte = corps.data.find((item) => item.slug === contrat.slug);
    expect(carte).toMatchObject({
      myRequest: { status: 'REJECTED' },
      season: { id: ouverte.id },
      myOrder: { id: commande.id, status: 'CANCELLED', number: commande.number, paid: false },
    });

    expect(await appel('GET', `/extra-contracts/${contrat.slug}/season`, { cookie: adherent.cookie }))
      .toMatchObject({ statut: 403, corps: { error: { code: 'REQUEST_REQUIRED' } } });

    await prisma.extraContractSeason.update({ where: { id: ouverte.id }, data: { status: 'CLOSED' } });
    const fermee = await appel('GET', '/extra-contracts/me', { cookie: adherent.cookie });
    expect(fermee.corps.data.find((item) => item.slug === contrat.slug).myOrder).toBeNull();
  });
});

// En dernier : il épuise le compteur des essais de mot de passe de ce serveur.
describe('Compteur des essais de mot de passe', () => {
  it('l\'annulation entame celui des règlements ; un refus d\'avant le mot de passe, non', async () => {
    const { commande } = await signe(s.une);
    const statuts = [];
    for (let essai = 0; essai < 21; essai += 1) {
      statuts.push((await annuler(s.une, commande, { password: 'pas-le-bon' })).statut);
    }

    expect(statuts.at(-1)).toBe(429);
    expect(statuts.filter((statut) => statut === 403).length).toBeGreaterThan(0);
    expect((await relire(commande)).status).toBe('ACCEPTED');
    expect(await annuler(s.une, { id: randomUUID() }, {})).toMatchObject({ statut: 404 });
  });
});
