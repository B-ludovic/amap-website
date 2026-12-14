/* L'équipe pointe les règlements d'une commande épicerie acceptée, de la route
   à la base : un pas en avant sans mot de passe (chèque attendu, en main, remis
   à la ferme ; virement attendu, reçu), toute autre destination avec celui de
   la session, refus au journal ; les dates suivent le statut ; un règlement
   d'une autre commande, d'une autre saison ou d'un compte supprimé est
   introuvable ; seuls les essais de mot de passe entament le compteur, le même
   que celui des règlements légumes ; la liste de la saison dit la commande payée
   d'après ce pointage. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';

import { contratDe } from '../helpers/contrats.js';
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const subscriptionsRoutes = (await import('../../src/routes/subscriptions.routes.js')).default;

const MARQUE = `pointage-${randomUUID()}`;
const MOT_DE_PASSE = 'tresorier-du-test';
const REFUS = 'Mot de passe incorrect : cette correction n\'a pas été enregistrée';

let serveur;
let base;
let ferme;
let admin;
let rang = 0;
const s = {};

const compte = async (role = 'MEMBER', champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: await bcrypt.hash(MOT_DE_PASSE, 4),
      firstName: 'Pointage',
      lastName: `Test${rang}`,
      role,
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

async function pointer(saison, commande, reglement, body, cookie = admin.cookie) {
  const res = await fetch(`${base}/extra-contract-seasons/${saison.id}/orders/${commande.id}/payments/${reglement.id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
  return { statut: res.status, corps: await res.json() };
}

const journal = (action, paymentId) => prisma.auditLog.findMany({
  where: { adminId: admin.id, action, details: { path: ['paymentId'], equals: paymentId } },
  orderBy: { createdAt: 'asc' },
});

const relire = (reglement) => prisma.extraContractPayment.findUnique({ where: { id: reglement.id } });

const saison = async (label) => {
  const creee = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `${label} ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  const date = await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: new Date(Date.UTC(2093, 5, 1, 22)) } });
  const produit = await prisma.extraContractProduct.create({
    data: { seasonId: creee.id, family: 'Confitures', label: 'Confiture de test', unitPriceCents: 450 },
  });
  return { ...creee, date, produit };
};

// Une commande acceptée et son règlement à la livraison, né attendu.
const acceptee = async (sais, paymentMethod = 'CHEQUE', user = null) => {
  const adherent = user ?? await compte();
  const commande = await prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: sais.id,
      status: 'ACCEPTED',
      number: `PTG-${MARQUE}-${rang}`,
      paymentCount: 1,
      paymentMethod,
      totalCents: 900,
      lines: { create: [{ productId: sais.produit.id, dateId: sais.date.id, quantity: 2, unitPriceCents: 450 }] },
    },
  });
  const reglement = await prisma.extraContractPayment.create({ data: { orderId: commande.id, dateId: sais.date.id, amountCents: 900 } });
  return { adherent, commande, reglement };
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use('/api/subscriptions', subscriptionsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte('ADMIN');
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  s.une = await saison('Épicerie pointée');
  s.autre = await saison('Épicerie voisine');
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
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('Pas en avant, sans mot de passe', () => {
  it('reste fermé à un adhérent', async () => {
    const { adherent, commande, reglement } = await acceptee(s.une);
    expect((await pointer(s.une, commande, reglement, { status: 'RECEIVED' }, adherent.cookie)).statut).toBe(403);
    expect((await relire(reglement)).status).toBe('EXPECTED');
  });

  it('mène un chèque d\'attendu à en main puis à remis à la ferme, chaque pas au journal', async () => {
    const { adherent, commande, reglement } = await acceptee(s.une);

    const enMain = await pointer(s.une, commande, reglement, { status: 'RECEIVED' });
    expect(enMain).toMatchObject({ statut: 200, corps: { message: 'Règlement mis à jour', data: { payment: { id: reglement.id, status: 'RECEIVED' } } } });
    const apresEnMain = await relire(reglement);
    expect(apresEnMain.receivedAt).toBeInstanceOf(Date);
    expect(apresEnMain.remittedAt).toBeNull();

    expect((await pointer(s.une, commande, reglement, { status: 'REMITTED' })).statut).toBe(200);
    const apresRemise = await relire(reglement);
    expect(apresRemise.status).toBe('REMITTED');
    expect(apresRemise.receivedAt).toEqual(apresEnMain.receivedAt);
    expect(apresRemise.remittedAt).toBeInstanceOf(Date);

    const lignes = await journal('UPDATE_EXTRA_CONTRACT_PAYMENT', reglement.id);
    expect(lignes).toHaveLength(2);
    expect(lignes[0]).toMatchObject({ severity: 'IMPORTANT', targetType: 'EXTRA_CONTRACT_ORDER', targetId: commande.id, targetLabel: adherent.email });
    expect(lignes.map((ligne) => ligne.details)).toEqual([
      { paymentId: reglement.id, method: 'CHEQUE', amountCents: 900, marcheArriere: false, before: { status: 'EXPECTED' }, after: { status: 'RECEIVED' } },
      { paymentId: reglement.id, method: 'CHEQUE', amountCents: 900, marcheArriere: false, before: { status: 'RECEIVED' }, after: { status: 'REMITTED' } },
    ]);
  });

  it('mène un virement d\'attendu à reçu, et lui refuse « remis à la ferme »', async () => {
    const { commande, reglement } = await acceptee(s.une, 'TRANSFER');

    expect((await pointer(s.une, commande, reglement, { status: 'RECEIVED' })).statut).toBe(200);
    expect((await relire(reglement)).receivedAt).toBeInstanceOf(Date);

    const refus = await pointer(s.une, commande, reglement, { status: 'REMITTED', password: MOT_DE_PASSE });
    expect(refus).toMatchObject({ statut: 400, corps: { error: { message: 'Un virement est attendu, reçu, manquant ou annulé' } } });
    expect((await relire(reglement)).status).toBe('RECEIVED');
  });

  it('refuse un statut absent ou inconnu avec la phrase du moyen', async () => {
    const { commande, reglement } = await acceptee(s.une);
    for (const body of [{}, { status: 'PAID' }, { status: 42 }]) {
      expect(await pointer(s.une, commande, reglement, body)).toMatchObject({
        statut: 400,
        corps: { error: { message: 'Un chèque est attendu, en main, remis à la ferme, rejeté ou rendu' } },
      });
    }
    expect((await relire(reglement)).status).toBe('EXPECTED');
  });

  it('laisse un règlement déjà dans l\'état demandé sans rien écrire', async () => {
    const { commande, reglement } = await acceptee(s.une);
    expect(await pointer(s.une, commande, reglement, { status: 'EXPECTED' })).toMatchObject({ statut: 200, corps: { message: 'Règlement mis à jour' } });
    expect((await relire(reglement)).updatedAt).toEqual(reglement.updatedAt);
    expect(await journal('UPDATE_EXTRA_CONTRACT_PAYMENT', reglement.id)).toEqual([]);
  });
});

describe('Correction, avec le mot de passe', () => {
  it('refuse sans mot de passe ou avec un mauvais, sans rien changer, et journalise chaque refus', async () => {
    const { commande, reglement } = await acceptee(s.une);
    await pointer(s.une, commande, reglement, { status: 'RECEIVED' });

    for (const body of [{ status: 'EXPECTED' }, { status: 'EXPECTED', password: 'faux' }]) {
      expect(await pointer(s.une, commande, reglement, body)).toMatchObject({ statut: 403, corps: { error: { message: REFUS } } });
    }
    expect((await relire(reglement)).status).toBe('RECEIVED');

    const refus = await journal('FAILED_EXTRA_CONTRACT_PAYMENT_REAUTH', reglement.id);
    expect(refus.map(({ severity, targetId, details }) => ({ severity, targetId, details }))).toEqual([
      { severity: 'CRITICAL', targetId: commande.id, details: { paymentId: reglement.id, from: 'RECEIVED', to: 'EXPECTED', motif: 'mot de passe absent' } },
      { severity: 'CRITICAL', targetId: commande.id, details: { paymentId: reglement.id, from: 'RECEIVED', to: 'EXPECTED', motif: 'mot de passe incorrect' } },
    ]);
  });

  it('ramène un chèque en main à attendu, qui perd sa date de remise en main, au journal en critique', async () => {
    const { commande, reglement } = await acceptee(s.une);
    await pointer(s.une, commande, reglement, { status: 'RECEIVED' });

    const correction = await pointer(s.une, commande, reglement, { status: 'EXPECTED', password: MOT_DE_PASSE });
    expect(correction).toMatchObject({ statut: 200, corps: { message: 'Correction enregistrée' } });
    expect(await relire(reglement)).toMatchObject({ status: 'EXPECTED', receivedAt: null, remittedAt: null });

    const [, ligne] = await journal('UPDATE_EXTRA_CONTRACT_PAYMENT', reglement.id);
    expect(ligne).toMatchObject({ severity: 'CRITICAL', details: { marcheArriere: true, before: { status: 'RECEIVED' }, after: { status: 'EXPECTED' } } });
  });

  it('ramène un chèque remis à en main : il garde sa date de remise en main, perd celle de la remise', async () => {
    const { commande, reglement } = await acceptee(s.une);
    await pointer(s.une, commande, reglement, { status: 'RECEIVED' });
    const enMain = await relire(reglement);
    await pointer(s.une, commande, reglement, { status: 'REMITTED' });

    expect((await pointer(s.une, commande, reglement, { status: 'RECEIVED', password: MOT_DE_PASSE })).statut).toBe(200);
    expect(await relire(reglement)).toMatchObject({ status: 'RECEIVED', receivedAt: enMain.receivedAt, remittedAt: null });
  });

  it('demande le mot de passe pour sauter « en main », et date alors les deux pas', async () => {
    const { commande, reglement } = await acceptee(s.une);

    expect((await pointer(s.une, commande, reglement, { status: 'REMITTED' })).statut).toBe(403);
    expect((await pointer(s.une, commande, reglement, { status: 'REMITTED', password: MOT_DE_PASSE })).statut).toBe(200);
    const apres = await relire(reglement);
    expect(apres.receivedAt).toBeInstanceOf(Date);
    expect(apres.remittedAt).toBeInstanceOf(Date);
  });

  it('garde les dates d\'un chèque rejeté, retire la remise d\'un chèque rendu', async () => {
    const { commande, reglement } = await acceptee(s.une);
    await pointer(s.une, commande, reglement, { status: 'RECEIVED' });
    await pointer(s.une, commande, reglement, { status: 'REMITTED' });
    const remis = await relire(reglement);

    await pointer(s.une, commande, reglement, { status: 'FAILED', password: MOT_DE_PASSE });
    expect(await relire(reglement)).toMatchObject({ status: 'FAILED', receivedAt: remis.receivedAt, remittedAt: remis.remittedAt });

    await pointer(s.une, commande, reglement, { status: 'RETURNED', password: MOT_DE_PASSE });
    expect(await relire(reglement)).toMatchObject({ status: 'RETURNED', receivedAt: remis.receivedAt, remittedAt: null });
  });
});

describe('Règlement introuvable', () => {
  it('ailleurs que dans sa commande, dans sa saison ou pour un compte supprimé', async () => {
    const { commande, reglement } = await acceptee(s.une);
    const voisine = await acceptee(s.une);
    const ailleurs = await acceptee(s.autre);
    const partie = await acceptee(s.une);
    await prisma.user.update({ where: { id: partie.adherent.id }, data: { deletedAt: new Date() } });

    const introuvable = { statut: 404, corps: { error: { message: 'Règlement introuvable pour cette commande' } } };
    expect(await pointer(s.une, voisine.commande, reglement, { status: 'RECEIVED' })).toMatchObject(introuvable);
    expect(await pointer(s.autre, commande, reglement, { status: 'RECEIVED' })).toMatchObject(introuvable);
    expect(await pointer(s.une, ailleurs.commande, ailleurs.reglement, { status: 'RECEIVED' })).toMatchObject(introuvable);
    expect(await pointer(s.une, partie.commande, partie.reglement, { status: 'RECEIVED' })).toMatchObject(introuvable);
    expect(await pointer(s.une, commande, { id: randomUUID() }, { status: 'RECEIVED' })).toMatchObject(introuvable);
    expect((await relire(reglement)).status).toBe('EXPECTED');
  });
});

describe('Payé, lu dans la liste de la saison', () => {
  const ligne = async (commande) => {
    const res = await fetch(`${base}/extra-contract-seasons/${s.une.id}/orders`, { headers: { cookie: admin.cookie } });
    return (await res.json()).data.orders.find((order) => order.id === commande.id);
  };

  it('suit le pointage : payée une fois le virement reçu, en attente de nouveau s\'il manque ou s\'il est annulé', async () => {
    const { commande, reglement } = await acceptee(s.une, 'TRANSFER');
    expect(await ligne(commande)).toMatchObject({ status: 'ACCEPTED', paid: false });

    await pointer(s.une, commande, reglement, { status: 'RECEIVED' });
    expect((await ligne(commande)).paid).toBe(true);

    await pointer(s.une, commande, reglement, { status: 'FAILED', password: MOT_DE_PASSE });
    expect((await ligne(commande)).paid).toBe(false);

    await pointer(s.une, commande, reglement, { status: 'RETURNED', password: MOT_DE_PASSE });
    expect((await ligne(commande)).paid).toBe(false);
  });

  it('payée avec un chèque en main comme avec un chèque remis', async () => {
    const { commande, reglement } = await acceptee(s.une);

    await pointer(s.une, commande, reglement, { status: 'RECEIVED' });
    expect((await ligne(commande)).paid).toBe(true);
    await pointer(s.une, commande, reglement, { status: 'REMITTED' });
    expect((await ligne(commande)).paid).toBe(true);
  });

  it('jamais payée hors d\'un contrat validé, même avec ses règlements remis', async () => {
    const { commande, reglement } = await acceptee(s.une);
    await prisma.extraContractPayment.update({ where: { id: reglement.id }, data: { status: 'REMITTED' } });
    await prisma.extraContractOrder.update({ where: { id: commande.id }, data: { status: 'REJECTED' } });

    expect(await ligne(commande)).toMatchObject({ status: 'REJECTED', paid: false });
  });
});

describe('Compteur des essais de mot de passe', () => {
  it('ne compte que les requêtes qui portent un mot de passe : passé le plafond, un pas en avant passe encore, pas les légumes', async () => {
    const { commande, reglement } = await acceptee(s.une);

    for (let i = 0; i < 25; i += 1) {
      expect((await pointer(s.une, commande, reglement, { status: 'EXPECTED' })).statut).toBe(200);
    }

    const statuts = [];
    for (let i = 0; i < 21; i += 1) {
      statuts.push((await pointer(s.une, commande, reglement, { status: 'FAILED', password: 'faux' })).statut);
    }
    expect(statuts.at(-1)).toBe(429);
    expect(statuts.filter((statut) => statut === 403).length).toBeLessThanOrEqual(20);

    expect((await pointer(s.une, commande, reglement, { status: 'RECEIVED' })).statut).toBe(200);

    const legumes = await fetch(`${base}/subscriptions/${randomUUID()}/cheques/${randomUUID()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({ status: 'REMITTED' }),
    });
    expect(legumes.status).toBe(429);
  });
});
