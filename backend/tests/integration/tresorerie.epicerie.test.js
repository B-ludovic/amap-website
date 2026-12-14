/* La trésorerie lit les règlements épicerie et remet à la ferme, d'un geste,
   les chèques en main d'une saison, de la route à la base : échéance lue sur la
   livraison ou sur la date du 2e règlement, moyen lu sur la commande, compte
   supprimé absent ; la remise ne touche que les chèques en main de la saison
   et laisse une ligne au journal. */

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

const MARQUE = `tresorerie-epicerie-${randomUUID()}`;
const LIVRAISON = new Date(Date.UTC(2094, 5, 1, 22));
const SECOND = new Date(Date.UTC(2094, 6, 14, 22));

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
      password: 'inutile',
      firstName: 'Tresorerie',
      lastName: `Test${rang}`,
      role,
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const saison = async (label) => {
  const creee = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `${label} ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  const date = await prisma.extraContractDate.create({ data: { seasonId: creee.id, date: LIVRAISON } });
  return { ...creee, date };
};

// Une commande acceptée, son 1er règlement à la livraison et, en 2 fois, le 2e à sa date.
const commande = async (sais, { paymentMethod = 'CHEQUE', statuts = ['EXPECTED'], user = null } = {}) => {
  const adherent = user ?? await compte();
  const creee = await prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: sais.id,
      status: 'ACCEPTED',
      number: `TRE-${MARQUE}-${rang}`,
      paymentCount: statuts.length,
      paymentMethod,
      totalCents: 1500,
    },
  });
  const reglements = [];
  for (const [rangReglement, status] of statuts.entries()) {
    reglements.push(await prisma.extraContractPayment.create({
      data: {
        orderId: creee.id,
        amountCents: rangReglement === 0 ? 1000 : 500,
        status,
        receivedAt: status === 'EXPECTED' ? null : new Date(Date.UTC(2094, 4, 1)),
        ...(rangReglement === 0 ? { dateId: sais.date.id } : { dueDate: SECOND }),
      },
    }));
  }
  return { adherent, commande: creee, reglements };
};

async function appel(chemin, { method = 'GET', cookie = admin.cookie } = {}) {
  const res = await fetch(`${base}${chemin}`, { method, headers: { cookie } });
  return { statut: res.status, corps: await res.json() };
}

const relire = (reglement) => prisma.extraContractPayment.findUnique({ where: { id: reglement.id } });
const lignesDe = (corps, ...ids) => corps.data.payments.filter((p) => ids.includes(p.id));

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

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
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  s.une = await saison('Épicerie remise');
  s.autre = await saison('Épicerie voisine');
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: users } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  if (admin) await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('Liste de la trésorerie', () => {
  it('reste fermée à un adhérent', async () => {
    const adherent = await compte();
    expect((await appel('/extra-contract-seasons/payments', { cookie: adherent.cookie })).statut).toBe(403);
  });

  it('donne chaque règlement avec son échéance, son moyen, sa commande et sa saison, par échéance', async () => {
    const { adherent, commande: cmd, reglements: [premier, second] } = await commande(s.une, { paymentMethod: 'TRANSFER', statuts: ['RECEIVED', 'EXPECTED'] });

    const { statut, corps } = await appel('/extra-contract-seasons/payments');
    expect(statut).toBe(200);
    expect(lignesDe(corps, premier.id, second.id)).toEqual([
      {
        id: premier.id, amountCents: 1000, status: 'RECEIVED', checkNumber: null,
        receivedAt: premier.receivedAt.toISOString(), remittedAt: null,
        method: 'TRANSFER', atDelivery: true, dueDate: LIVRAISON.toISOString(),
        orderId: cmd.id, orderNumber: cmd.number, orderStatus: 'ACCEPTED', member: `${adherent.firstName} ${adherent.lastName}`,
        season: { id: s.une.id, label: s.une.label, chequePayee: 'Ferme du test', contract: { slug: 'epicerie', label: 'Contrat épicerie' } },
      },
      {
        id: second.id, amountCents: 500, status: 'EXPECTED', checkNumber: null, receivedAt: null, remittedAt: null,
        method: 'TRANSFER', atDelivery: false, dueDate: SECOND.toISOString(),
        orderId: cmd.id, orderNumber: cmd.number, orderStatus: 'ACCEPTED', member: `${adherent.firstName} ${adherent.lastName}`,
        season: { id: s.une.id, label: s.une.label, chequePayee: 'Ferme du test', contract: { slug: 'epicerie', label: 'Contrat épicerie' } },
      },
    ]);
  });

  it('range par échéance même quand le 2e règlement est créé avant le 1er', async () => {
    const adherent = await compte();
    const cmd = await prisma.extraContractOrder.create({
      data: { userId: adherent.id, seasonId: s.une.id, status: 'ACCEPTED', number: `TRE-${MARQUE}-ordre`, paymentCount: 2, paymentMethod: 'CHEQUE', totalCents: 1500 },
    });
    const second = await prisma.extraContractPayment.create({ data: { orderId: cmd.id, amountCents: 500, dueDate: SECOND } });
    const premier = await prisma.extraContractPayment.create({ data: { orderId: cmd.id, amountCents: 1000, dateId: s.une.date.id } });

    const { corps } = await appel('/extra-contract-seasons/payments');
    expect(lignesDe(corps, premier.id, second.id).map((p) => p.id)).toEqual([premier.id, second.id]);
  });

  it('écarte le règlement d\'un compte supprimé', async () => {
    const supprime = await compte('MEMBER', { deletedAt: new Date() });
    const { reglements: [reglement] } = await commande(s.une, { user: supprime });
    const { corps } = await appel('/extra-contract-seasons/payments');
    expect(lignesDe(corps, reglement.id)).toEqual([]);
  });
});

describe('Remise à la ferme d\'une saison', () => {
  it('reste fermée à un adhérent, et répond 404 pour une saison inconnue', async () => {
    const adherent = await compte();
    expect((await appel(`/extra-contract-seasons/${s.une.id}/payments/remit`, { method: 'POST', cookie: adherent.cookie })).statut).toBe(403);
    expect(await appel(`/extra-contract-seasons/${randomUUID()}/payments/remit`, { method: 'POST' })).toMatchObject({
      statut: 404, corps: { error: { message: 'Saison introuvable' } },
    });
  });

  it('remet les seuls chèques en main de la saison, dates tenues, une ligne au journal', async () => {
    const enMain = await commande(s.une, { statuts: ['RECEIVED', 'RECEIVED'] });
    const attendu = await commande(s.une, { statuts: ['EXPECTED'] });
    const virement = await commande(s.une, { paymentMethod: 'TRANSFER', statuts: ['RECEIVED'] });
    const voisine = await commande(s.autre, { statuts: ['RECEIVED'] });
    const supprime = await commande(s.une, { statuts: ['RECEIVED'], user: await compte('MEMBER', { deletedAt: new Date() }) });

    const avant = new Date();
    const reponse = await appel(`/extra-contract-seasons/${s.une.id}/payments/remit`, { method: 'POST' });
    expect(reponse).toMatchObject({ statut: 200, corps: { message: '2 chèques remis à la ferme', data: { count: 2 } } });

    for (const reglement of enMain.reglements) {
      const relu = await relire(reglement);
      expect(relu.status).toBe('REMITTED');
      expect(relu.receivedAt).toEqual(reglement.receivedAt);
      expect(relu.remittedAt.getTime()).toBeGreaterThanOrEqual(avant.getTime() - 1000);
    }
    expect((await relire(attendu.reglements[0])).status).toBe('EXPECTED');
    expect((await relire(virement.reglements[0])).status).toBe('RECEIVED');
    expect((await relire(voisine.reglements[0])).status).toBe('RECEIVED');
    expect((await relire(supprime.reglements[0])).status).toBe('RECEIVED');

    const lignes = await prisma.auditLog.findMany({ where: { adminId: admin.id, targetId: s.une.id } });
    expect(lignes).toHaveLength(1);
    expect(lignes[0]).toMatchObject({
      action: 'UPDATE_EXTRA_CONTRACT_PAYMENT', severity: 'IMPORTANT', targetType: 'EXTRA_CONTRACT_SEASON', targetLabel: s.une.label,
    });
    expect(lignes[0].details).toEqual({
      geste: 'REMIT_TO_FARM',
      paymentIds: expect.arrayContaining(enMain.reglements.map((r) => r.id)),
      amountCents: 1500,
    });
    expect(lignes[0].details.paymentIds).toHaveLength(2);
  });

  it('dit « 1 chèque remis » au singulier, puis refuse quand plus rien n\'est en main, sans journal', async () => {
    const seule = await saison('Épicerie seule');
    const { reglements: [reglement] } = await commande(seule, { statuts: ['RECEIVED'] });

    expect(await appel(`/extra-contract-seasons/${seule.id}/payments/remit`, { method: 'POST' })).toMatchObject({
      statut: 200, corps: { message: '1 chèque remis à la ferme', data: { count: 1 } },
    });
    expect((await relire(reglement)).status).toBe('REMITTED');

    expect(await appel(`/extra-contract-seasons/${seule.id}/payments/remit`, { method: 'POST' })).toMatchObject({
      statut: 409, corps: { error: { message: 'Aucun chèque en main pour cette saison' } },
    });
    expect(await prisma.auditLog.count({ where: { adminId: admin.id, targetId: seule.id } })).toBe(1);
  });
});
