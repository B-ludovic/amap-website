/* L'équipe renvoie un contrat signé en correction, de la route à la base : mot de
   passe de la session, refus au journal ; seul un contrat validé, saison ouverte,
   sans livraison passée ni règlement pointé, se renvoie, une seule fois même sous
   deux clics ; le numéro et les lignes restent, les règlements attendus
   disparaissent, l'accord tient ; une ligne au journal et un courriel. L'adhérent
   le signe à nouveau sous son numéro, au prix du jour, avec l'accord de la saison ;
   un contrat en correction s'annule, jamais en même temps qu'il se signe. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';

const courriels = vi.hoisted(() => ({
  sendExtraContractOrderReopened: vi.fn(async () => ({ success: true })),
  sendExtraContractOrderCancelled: vi.fn(async () => ({ success: true })),
  sendExtraContractOrderSigned: vi.fn(async () => ({ success: true })),
  sendExtraContractOrderNotice: vi.fn(async () => ({ success: true })),
}));
vi.mock('../../src/services/email.service.js', () => ({ default: courriels }));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const extraContractsRoutes = (await import('../../src/routes/extra-contracts.routes.js')).default;

const MARQUE = `correction-${randomUUID()}`;
const COURT = MARQUE.slice(-6).toUpperCase();
const MOT_DE_PASSE = 'tresorier-du-test';
const REFUS = 'Mot de passe incorrect : le contrat n\'a pas été renvoyé en correction';
const PAS_VALIDE = 'Seul un contrat validé se renvoie en correction';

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
      firstName: 'Correction',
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

const renvoyer = (saison, commande, body = { password: MOT_DE_PASSE }, cookie = admin.cookie) => appel(
  'POST', `/extra-contract-seasons/${saison.id}/orders/${commande.id}/reopen`, { cookie, body },
);

const annuler = (saison, commande) => appel(
  'POST', `/extra-contract-seasons/${saison.id}/orders/${commande.id}/cancel`, { body: { password: MOT_DE_PASSE } },
);

// La commande que l'adhérent signe : une ligne sur la livraison à venir, au prix montré.
const saisie = (sais, { quantity = 3, prix = 450, paymentCount = 1, notes = 'Précision corrigée' } = {}) => ({
  seasonId: sais.id,
  paymentMethod: 'CHEQUE',
  paymentCount,
  notes,
  expectedTotalCents: quantity * prix,
  lines: [{ productId: sais.produit.id, dateId: sais.date.id, quantity }],
});

const signer = (adherent, sais, champs) => appel('POST', `/extra-contracts/${contrat.slug}/orders`, {
  cookie: adherent.cookie,
  body: { ...saisie(sais, champs), signed: true },
});

const journal = (action, champ, valeur) => prisma.auditLog.findMany({
  where: { action, details: { path: [champ], equals: valeur } },
  orderBy: { createdAt: 'asc' },
});

const relire = (commande) => prisma.extraContractOrder.findUnique({
  where: { id: commande.id },
  include: { payments: { orderBy: { amountCents: 'asc' } }, lines: true },
});

const saison = async (label, status = 'CLOSED') => {
  const creee = await prisma.extraContractSeason.create({
    data: { contractId: contrat.id, label: `${label} ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status },
  });
  const date = await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: new Date(Date.UTC(2094, 5, 1, 22)) } });
  const passee = await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: new Date(Date.UTC(2020, 5, 1, 22)) } });
  const produit = await prisma.extraContractProduct.create({
    data: { seasonId: creee.id, family: 'Confitures', label: 'Confiture de test', unitPriceCents: 450 },
  });
  return { ...creee, date, passee, produit };
};

/* Un contrat signé, ses règlements dans les états voulus (montants croissants
   pour les relire dans l'ordre), et l'accord de sa saison. */
const signe = async (sais, { statuts = ['EXPECTED'], status = 'ACCEPTED', user = null, accord = true, passee = false } = {}) => {
  const adherent = user ?? await compte();
  const maintenant = new Date();
  const lignes = [{ productId: sais.produit.id, dateId: sais.date.id, quantity: 2, unitPriceCents: 450 }];
  if (passee) lignes.push({ productId: sais.produit.id, dateId: sais.passee.id, quantity: 1, unitPriceCents: 450 });
  const commande = await prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: sais.id,
      status,
      number: ['ACCEPTED', 'REOPENED', 'CANCELLED'].includes(status) ? `COR-${COURT}-${rang}` : null,
      paymentCount: Math.max(statuts.length, 1),
      paymentMethod: 'CHEQUE',
      notes: 'Précision d\'origine',
      totalCents: 900,
      processedAt: status === 'ACCEPTED' ? maintenant : null,
      signedAt: status === 'ACCEPTED' ? maintenant : null,
      lines: { create: lignes },
    },
  });
  for (const [index, statut] of statuts.entries()) {
    await prisma.extraContractPayment.create({
      data: {
        orderId: commande.id,
        amountCents: 100 * (index + 1),
        status: statut,
        ...(index === 0 ? { dateId: sais.date.id } : { dueDate: new Date(Date.UTC(2094, 6, 1, 22)) }),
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
      slug: `correction-${COURT.toLowerCase()}`,
      numberPrefix: `C${COURT}`,
      producerId: ferme.id,
      isVisible: true,
    },
  });
  s.ouverte = await saison('Épicerie ouverte', 'OPEN');
  s.fermee = await saison('Épicerie fermée');
});

beforeEach(() => {
  for (const envoi of Object.values(courriels)) envoi.mockClear();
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
  const comptes = await prisma.user.findMany({ where: users, select: { id: true } });
  // La signature s'écrit au journal sous le compte de l'adhérent.
  await prisma.auditLog.deleteMany({ where: { adminId: { in: comptes.map(({ id }) => id) } } });
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('Qui peut renvoyer, et quoi', () => {
  it('reste fermé à un adhérent', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    expect((await renvoyer(s.ouverte, commande, {}, adherent.cookie)).statut).toBe(403);
    expect((await relire(commande)).status).toBe('ACCEPTED');
  });

  it('introuvable par une autre saison, ou sous un compte supprimé', async () => {
    const { commande } = await signe(s.ouverte);
    expect(await renvoyer(s.fermee, commande, {})).toMatchObject({ statut: 404, corps: { error: { message: 'Commande introuvable' } } });

    const supprime = await compte('MEMBER', { deletedAt: new Date() });
    const { commande: orpheline } = await signe(s.ouverte, { user: supprime });
    expect((await renvoyer(s.ouverte, orpheline, {})).statut).toBe(404);
    expect((await relire(orpheline)).status).toBe('ACCEPTED');
  });

  it('seul un contrat validé se renvoie, avant tout mot de passe', async () => {
    for (const status of ['PENDING', 'REJECTED', 'WITHDRAWN', 'CANCELLED']) {
      const { commande } = await signe(s.ouverte, { status, statuts: [], accord: false });
      expect(await renvoyer(s.ouverte, commande, {})).toMatchObject({ statut: 409, corps: { error: { message: PAS_VALIDE } } });
      expect((await relire(commande)).status).toBe(status);
    }
    const { commande: rouverte } = await signe(s.ouverte, { status: 'REOPENED', statuts: [], accord: false });
    expect(await renvoyer(s.ouverte, rouverte, {})).toMatchObject({ statut: 409, corps: { error: { message: 'Ce contrat est déjà en correction' } } });
    expect(await journal('FAILED_EXTRA_CONTRACT_REOPEN_REAUTH', 'orderId', rouverte.id)).toHaveLength(0);
  });

  it('saison fermée, livraison passée ou règlement pointé : refusé avant tout mot de passe, rien ne bouge', async () => {
    const { commande: fermee } = await signe(s.fermee);
    expect(await renvoyer(s.fermee, fermee, {})).toMatchObject({
      statut: 409, corps: { error: { message: 'La saison n\'est plus ouverte : ce contrat ne peut plus être corrigé en ligne' } },
    });

    const { commande: livree } = await signe(s.ouverte, { passee: true });
    expect(await renvoyer(s.ouverte, livree, {})).toMatchObject({
      statut: 409, corps: { error: { message: 'Une livraison de ce contrat est passée : il ne se renvoie plus en correction' } },
    });

    for (const statut of ['RECEIVED', 'REMITTED', 'FAILED', 'RETURNED', 'CANCELLED']) {
      const { commande } = await signe(s.ouverte, { statuts: ['EXPECTED', statut] });
      expect(await renvoyer(s.ouverte, commande, {})).toMatchObject({
        statut: 409, corps: { error: { message: 'Un règlement de ce contrat est déjà pointé : corrigez-le d\'abord, ou annulez le contrat' } },
      });
      expect((await relire(commande)).payments.map((reglement) => reglement.status)).toEqual(['EXPECTED', statut]);
    }

    for (const commande of [fermee, livree]) {
      expect((await relire(commande)).status).toBe('ACCEPTED');
      expect(await journal('FAILED_EXTRA_CONTRACT_REOPEN_REAUTH', 'orderId', commande.id)).toHaveLength(0);
    }
  });
});

describe('Mot de passe', () => {
  it('absent ou faux : rien ne change, le refus est au journal', async () => {
    const { adherent, commande } = await signe(s.ouverte);

    for (const body of [{}, { password: 'pas-le-bon' }]) {
      expect(await renvoyer(s.ouverte, commande, body)).toMatchObject({ statut: 403, corps: { error: { message: REFUS } } });
    }

    const apres = await relire(commande);
    expect(apres).toMatchObject({ status: 'ACCEPTED', reopenedAt: null });
    expect(apres.payments).toHaveLength(1);
    expect((await demandeDe(adherent)).status).toBe('APPROVED');
    expect(await journal('FAILED_EXTRA_CONTRACT_REOPEN_REAUTH', 'orderId', commande.id)).toHaveLength(2);
    expect(courriels.sendExtraContractOrderReopened).not.toHaveBeenCalled();
  });
});

describe('Renvoi', () => {
  it('le contrat passe en correction : numéro, lignes, précisions et accord gardés, règlements attendus effacés ; journal et courriel', async () => {
    const { adherent, commande } = await signe(s.ouverte, { statuts: ['EXPECTED', 'EXPECTED'] });
    const avant = await relire(commande);

    expect(await renvoyer(s.ouverte, commande)).toMatchObject({
      statut: 200,
      corps: { success: true, message: `Contrat renvoyé en correction : n° ${commande.number}.`, data: { id: commande.id, status: 'REOPENED', number: commande.number } },
    });

    const apres = await relire(commande);
    expect(apres).toMatchObject({ status: 'REOPENED', number: commande.number, notes: avant.notes, totalCents: 900, signedAt: avant.signedAt });
    expect(apres.reopenedAt).toBeInstanceOf(Date);
    expect(apres.payments).toEqual([]);
    expect(apres.lines).toEqual(avant.lines);
    expect(await demandeDe(adherent)).toMatchObject({ status: 'APPROVED', seasonId: s.ouverte.id });

    const [ligne] = await journal('REOPEN_EXTRA_CONTRACT_ORDER', 'number', commande.number);
    expect(ligne).toMatchObject({
      adminId: admin.id,
      severity: 'CRITICAL',
      targetType: 'EXTRA_CONTRACT_ORDER',
      targetId: commande.id,
      details: {
        number: commande.number,
        seasonId: s.ouverte.id,
        totalCents: 900,
        paymentMethod: 'CHEQUE',
        deletedPayments: avant.payments.map(({ id, amountCents }, index) => ({
          id,
          amountCents,
          dueDate: (index === 0 ? s.ouverte.date.date : new Date(Date.UTC(2094, 6, 1, 22))).toISOString(),
        })),
      },
    });
    expect(JSON.stringify(ligne.details)).not.toContain(adherent.email);
    expect(JSON.stringify(ligne.details)).not.toContain(MOT_DE_PASSE);

    expect(courriels.sendExtraContractOrderReopened).toHaveBeenCalledTimes(1);
    expect(courriels.sendExtraContractOrderReopened.mock.calls[0][0]).toMatchObject({
      id: commande.id,
      number: commande.number,
      status: 'REOPENED',
      paid: false,
      user: { email: adherent.email, firstName: adherent.firstName },
      season: { label: s.ouverte.label, contract: { label: contrat.label, slug: contrat.slug } },
    });

    expect(await renvoyer(s.ouverte, commande, {})).toMatchObject({ statut: 409, corps: { error: { message: 'Ce contrat est déjà en correction' } } });
    expect(courriels.sendExtraContractOrderReopened).toHaveBeenCalledTimes(1);
  });

  it('deux renvois au même instant : un seul passe', async () => {
    const { commande } = await signe(s.ouverte);
    const reponses = await Promise.all([renvoyer(s.ouverte, commande), renvoyer(s.ouverte, commande)]);

    expect(reponses.map((reponse) => reponse.statut).sort()).toEqual([200, 409]);
    expect(courriels.sendExtraContractOrderReopened).toHaveBeenCalledTimes(1);
    expect(await journal('REOPEN_EXTRA_CONTRACT_ORDER', 'number', commande.number)).toHaveLength(1);
  });

  it('la liste de l\'équipe et la carte de l\'adhérent le disent en correction ; la saison reste lisible avec l\'accord', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    await renvoyer(s.ouverte, commande);

    const { corps } = await appel('GET', `/extra-contract-seasons/${s.ouverte.id}/orders`);
    const lue = corps.data.orders.find((commandeLue) => commandeLue.id === commande.id);
    expect(lue).toMatchObject({ status: 'REOPENED', paid: false, payments: [] });
    expect(new Date(lue.reopenedAt)).toEqual((await relire(commande)).reopenedAt);

    const carte = (await appel('GET', '/extra-contracts/me', { cookie: adherent.cookie })).corps.data
      .find((item) => item.slug === contrat.slug);
    expect(carte).toMatchObject({
      myRequest: { status: 'APPROVED' },
      season: { id: s.ouverte.id },
      myOrder: { id: commande.id, status: 'REOPENED', number: commande.number, paid: false, notes: 'Précision d\'origine' },
    });
    expect(carte.myOrder.lines).toEqual([expect.objectContaining({ productId: s.ouverte.produit.id, dateId: s.ouverte.date.id, quantity: 2 })]);
    expect((await appel('GET', `/extra-contracts/${contrat.slug}/season`, { cookie: adherent.cookie })).statut).toBe(200);
  });
});

describe('Nouvelle signature', () => {
  it('sous le même numéro, au prix du jour : lignes remplacées, règlements recréés, journal et courriels de la signature', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    await renvoyer(s.ouverte, commande);
    const rouverte = await relire(commande);
    await prisma.extraContractProduct.update({ where: { id: s.ouverte.produit.id }, data: { unitPriceCents: 500 } });

    try {
      const apercu = await appel('POST', `/extra-contracts/${contrat.slug}/orders/preview`, {
        cookie: adherent.cookie, body: saisie(s.ouverte, { quantity: 10, prix: 500, paymentCount: 2 }),
      });
      expect(apercu.statut).toBe(200);

      const reponse = await signer(adherent, s.ouverte, { quantity: 10, prix: 500, paymentCount: 2 });
      expect(reponse).toMatchObject({
        statut: 201,
        corps: { message: `Contrat validé : n° ${commande.number}. Le récapitulatif vous est envoyé par email.`, data: { id: commande.id, number: commande.number } },
      });
    } finally {
      await prisma.extraContractProduct.update({ where: { id: s.ouverte.produit.id }, data: { unitPriceCents: 450 } });
    }

    const apres = await relire(commande);
    expect(apres).toMatchObject({ status: 'ACCEPTED', number: commande.number, totalCents: 5000, paymentCount: 2, notes: 'Précision corrigée' });
    expect(apres.signedAt.getTime()).toBeGreaterThan(rouverte.signedAt.getTime());
    expect(apres.processedAt).toEqual(apres.signedAt);
    expect(apres.reopenedAt).toEqual(rouverte.reopenedAt);
    expect(apres.lines.map(({ dateId, quantity, unitPriceCents }) => ({ dateId, quantity, unitPriceCents })))
      .toEqual([{ dateId: s.ouverte.date.id, quantity: 10, unitPriceCents: 500 }]);
    expect(apres.payments.map(({ amountCents, status }) => ({ amountCents, status })))
      .toEqual([{ amountCents: 2500, status: 'EXPECTED' }, { amountCents: 2500, status: 'EXPECTED' }]);

    expect(await prisma.extraContractOrder.count({ where: { userId: adherent.id } })).toBe(1);
    expect(await journal('SIGN_EXTRA_CONTRACT_ORDER', 'number', commande.number)).toHaveLength(1);
    expect(courriels.sendExtraContractOrderSigned).toHaveBeenCalledTimes(1);
    expect(courriels.sendExtraContractOrderNotice).toHaveBeenCalledTimes(1);
  });

  it('sans l\'accord de la saison, le formulaire reste fermé et le contrat en correction', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    await renvoyer(s.ouverte, commande);
    await prisma.extraContractRequest.updateMany({ where: { userId: adherent.id }, data: { status: 'REJECTED' } });

    expect(await appel('GET', `/extra-contracts/${contrat.slug}/season`, { cookie: adherent.cookie }))
      .toMatchObject({ statut: 403, corps: { error: { code: 'REQUEST_REQUIRED' } } });
    expect(await signer(adherent, s.ouverte)).toMatchObject({ statut: 403, corps: { error: { code: 'REQUEST_REQUIRED' } } });
    expect(await relire(commande)).toMatchObject({ status: 'REOPENED', payments: [] });
    expect(courriels.sendExtraContractOrderSigned).not.toHaveBeenCalled();
  });
});

describe('Annulation d\'un contrat en correction', () => {
  it('s\'annule comme un contrat validé : l\'accord tombe, rien à annuler côté règlements', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    await renvoyer(s.ouverte, commande);

    expect(await annuler(s.ouverte, commande)).toMatchObject({ statut: 200, corps: { data: { status: 'CANCELLED' } } });
    expect(await relire(commande)).toMatchObject({ status: 'CANCELLED', payments: [] });
    expect((await demandeDe(adherent)).status).toBe('REJECTED');
    expect(courriels.sendExtraContractOrderCancelled).toHaveBeenCalledTimes(1);
  });

  it('annulé pendant que l\'adhérent le signe : jamais validé à la fin, chaque règlement annulé, l\'accord tombé', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    await renvoyer(s.ouverte, commande);

    const [annulation, signature] = await Promise.all([annuler(s.ouverte, commande), signer(adherent, s.ouverte)]);

    expect(annulation.statut).toBe(200);
    expect([201, 403]).toContain(signature.statut);
    const apres = await relire(commande);
    expect(apres.status).toBe('CANCELLED');
    expect(apres.payments.every((reglement) => reglement.status === 'CANCELLED')).toBe(true);
    expect(apres.payments).toHaveLength(signature.statut === 201 ? 1 : 0);
    expect((await demandeDe(adherent)).status).toBe('REJECTED');
    expect(await prisma.extraContractOrder.count({ where: { userId: adherent.id } })).toBe(1);
  });
  it('l\'annulation attend le verrou de la signature de l\'adhérent', async () => {
    const { adherent, commande } = await signe(s.ouverte);
    await renvoyer(s.ouverte, commande);

    let annulation;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`extra-contract-order-${adherent.id}`}))`;
      annulation = annuler(s.ouverte, commande);
      await new Promise((resolve) => { setTimeout(resolve, 400); });
      expect((await prisma.extraContractOrder.findUnique({ where: { id: commande.id } })).status).toBe('REOPENED');
    });

    expect((await annulation).statut).toBe(200);
    expect((await relire(commande)).status).toBe('CANCELLED');
  });
});

// En dernier : il épuise le compteur des essais de mot de passe de ce serveur.
describe('Compteur des essais de mot de passe', () => {
  it('le renvoi entame celui des règlements ; un refus d\'avant le mot de passe, non', async () => {
    const { commande } = await signe(s.ouverte);
    const statuts = [];
    for (let essai = 0; essai < 21; essai += 1) {
      statuts.push((await renvoyer(s.ouverte, commande, { password: 'pas-le-bon' })).statut);
    }

    expect(statuts.at(-1)).toBe(429);
    expect(statuts.filter((statut) => statut === 403).length).toBeGreaterThan(0);
    expect((await relire(commande)).status).toBe('ACCEPTED');
    expect(await renvoyer(s.ouverte, { id: randomUUID() }, {})).toMatchObject({ statut: 404 });
  });
});
