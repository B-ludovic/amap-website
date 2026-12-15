/* Une livraison épicerie déplacée par l'équipe : chaque contrat validé qui y porte des
   produits reçoit aussitôt la nouvelle date ; l'avis des 30 jours se recale sur elle,
   sans doublon quand le courriel du déplacement en tient lieu. Contre la base de test. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { contratDe } from '../helpers/contrats.js';
import { secondDueDate } from '../../src/utils/extraContractPayments.js';

const { courriels } = vi.hoisted(() => ({
  courriels: { livraison: vi.fn(), reglement: vi.fn() },
}));

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendExtraContractDeliveryNotice: courriels.livraison,
    sendExtraContractPaymentNotice: courriels.reglement,
  },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const { announceMovedDelivery, checkExtraContractReminders } = await import('../../src/jobs/extraContractReminder.job.js');

const MARQUE = `livraison-deplacee-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;
const MAINTENANT = new Date('2097-03-01T08:00:00Z');
const dansJours = (n) => new Date(MAINTENANT.getTime() + n * JOUR);
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;
let admin;
let ferme;
let rang = 0;

const compte = async (champs = {}) => {
  rang += 1;
  return prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Deplacement',
      lastName: `Test${rang}`,
      emailVerified: true,
      ...champs,
    },
  });
};

const saison = async (...jours) => {
  rang += 1;
  return prisma.extraContractSeason.create({
    data: {
      contractId: await contratDe('epicerie'),
      label: `Épicerie ${MARQUE}-${rang}`,
      producerId: ferme.id,
      chequePayee: 'Ferme du test',
      status: 'CLOSED',
      dates: { create: jours.map((jour) => ({ date: dansJours(jour) })) },
      products: { create: [{ family: 'Confitures', label: 'Confiture de test', unitPriceCents: 450 }] },
    },
    include: { dates: { orderBy: { date: 'asc' } }, products: true },
  });
};

const commande = async (sais, { status = 'ACCEPTED', user = null, paymentMethod = 'CHEQUE' } = {}) => {
  const adherent = user ?? await compte();
  rang += 1;
  return prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: sais.id,
      status,
      number: `DEP-${MARQUE}-${rang}`,
      paymentCount: 1,
      paymentMethod,
      totalCents: 900 * sais.dates.length,
      processedAt: dansJours(-60),
      lines: { create: sais.dates.map((date) => ({ productId: sais.products[0].id, dateId: date.id, quantity: 2, unitPriceCents: 450 })) },
    },
  });
};

// En 2 fois : le 1er à la première livraison, le 2e un mois plus tard.
const enDeuxFois = async (cmd, sais, { status = 'EXPECTED' } = {}) => {
  await prisma.extraContractPayment.create({ data: { orderId: cmd.id, dateId: sais.dates[0].id, amountCents: 500 } });
  return prisma.extraContractPayment.create({
    data: { orderId: cmd.id, dueDate: secondDueDate(sais.dates[0].date), amountCents: 400, status, reminderSentAt: dansJours(-1) },
  });
};

// L'équipe déplace la date : la ligne de date change, les commandes la suivent.
const deplacer = async (sais, jour) => {
  const [{ id, date: from }] = sais.dates;
  const { date: to } = await prisma.extraContractDate.update({ where: { id }, data: { date: dansJours(jour) } });
  return announceMovedDelivery({ dateId: id, from, to, now: MAINTENANT });
};

const avisDe = (cmd) => courriels.livraison.mock.calls.map(([arg]) => arg).filter((arg) => arg.order.id === cmd.id);
const lignesAvis = (cmd) => prisma.extraContractDeliveryReminder.findMany({ where: { orderId: cmd.id } });

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const user = await compte({ role: 'ADMIN' });
  admin = `authToken=${jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET)}`;
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
});

beforeEach(() => {
  courriels.livraison.mockReset().mockResolvedValue({ success: true });
  courriels.reglement.mockReset().mockResolvedValue({ success: true });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.extraContractPayment.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: comptes } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: comptes } });
  if (ferme) {
    await prisma.auditLog.deleteMany({ where: { targetLabel: { startsWith: `Épicerie ${MARQUE}` } } });
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

describe('Le courriel du déplacement', () => {
  it('au-delà de 30 jours, part aussitôt avec les deux dates, et l\'avis repart 30 jours avant la nouvelle', async () => {
    const sais = await saison(10);
    const cmd = await commande(sais);
    const premier = await prisma.extraContractPayment.create({ data: { orderId: cmd.id, dateId: sais.dates[0].id, amountCents: 900 } });
    await checkExtraContractReminders(MAINTENANT);
    expect(avisDe(cmd)).toHaveLength(1);
    courriels.livraison.mockClear();

    const bilan = await deplacer(sais, 60);

    expect(bilan).toEqual({ envoyes: 1, echecs: 0 });
    const [envoi] = avisDe(cmd);
    expect(envoi).toMatchObject({ date: dansJours(60), ancienneDate: dansJours(10), ref: cmd.id, premier: { id: premier.id } });
    expect(envoi.lignes).toEqual([{ family: 'Confitures', label: 'Confiture de test', quantity: 2, unitPriceCents: 450 }]);
    expect(await lignesAvis(cmd)).toEqual([]);

    courriels.livraison.mockClear();
    await checkExtraContractReminders(MAINTENANT);
    expect(avisDe(cmd)).toEqual([]);
    await checkExtraContractReminders(dansJours(31));
    expect(avisDe(cmd).map((arg) => [arg.date, arg.ancienneDate])).toEqual([[dansJours(60), undefined]]);
  });

  it('à moins de 30 jours, tient lieu d\'avis : la tâche n\'en renvoie pas', async () => {
    const sais = await saison(60);
    const cmd = await commande(sais);

    expect(await deplacer(sais, 12)).toEqual({ envoyes: 1, echecs: 0 });

    const lignes = await lignesAvis(cmd);
    expect(lignes).toHaveLength(1);
    expect(avisDe(cmd)[0].ref).toBe(lignes[0].id);
    courriels.livraison.mockClear();
    await checkExtraContractReminders(MAINTENANT);
    expect(avisDe(cmd)).toEqual([]);
  });

  it('prévient les contrats validés et en correction de comptes ouverts, et eux seuls', async () => {
    const sais = await saison(60);
    const valide = await commande(sais);
    const enCorrection = await commande(sais, { status: 'REOPENED' });
    const autres = [];
    for (const status of ['PENDING', 'CANCELLED']) autres.push(await commande(sais, { status }));
    autres.push(await commande(sais, { user: await compte({ deletedAt: dansJours(-1) }) }));

    expect(await deplacer(sais, 50)).toEqual({ envoyes: 2, echecs: 0 });

    expect(avisDe(valide)).toHaveLength(1);
    expect(avisDe(enCorrection).map((arg) => [arg.ancienneDate, arg.premier])).toEqual([[dansJours(60), null]]);
    expect(autres.flatMap(avisDe)).toEqual([]);
  });

  it('se tait quand la nouvelle date est passée, et laisse les avis tels quels', async () => {
    const sais = await saison(10);
    const cmd = await commande(sais);
    await checkExtraContractReminders(MAINTENANT);
    courriels.livraison.mockClear();

    expect(await deplacer(sais, -2)).toEqual({ envoyes: 0, echecs: 0 });

    expect(avisDe(cmd)).toEqual([]);
    expect(await lignesAvis(cmd)).toHaveLength(1);
  });

  it('refusé à moins de 30 jours, rend la main à l\'avis habituel', async () => {
    const sais = await saison(60);
    const cmd = await commande(sais);
    courriels.livraison.mockResolvedValueOnce({ success: false, error: new Error('quota') });

    expect(await deplacer(sais, 12)).toEqual({ envoyes: 0, echecs: 1 });

    expect(await lignesAvis(cmd)).toEqual([]);
    courriels.livraison.mockClear();
    await checkExtraContractReminders(MAINTENANT);
    expect(avisDe(cmd).map((arg) => [arg.date, arg.ancienneDate])).toEqual([[dansJours(12), undefined]]);
  });
});

describe('Le message de l\'écran', () => {
  const deplacerParLaRoute = async (sais, date, rangDate = 0) => {
    const res = await fetch(`${base}/extra-contract-seasons/${sais.id}/dates/${sais.dates[rangDate].id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie: admin },
      body: JSON.stringify({ date }),
    });
    return { statut: res.status, corps: await res.json() };
  };

  it('compte les adhérents prévenus et les emails qui ne sont pas partis', async () => {
    const sais = await saison(60);
    await commande(sais);
    await commande(sais);
    courriels.livraison.mockResolvedValueOnce({ success: false, error: new Error('quota') });

    const premier = await deplacerParLaRoute(sais, '2098-05-06');

    expect(premier.statut).toBe(200);
    expect(premier.corps.message).toBe('Livraison déplacée au 6 mai 2098 : ce qui y était commandé suit, 1 adhérent prévenu par email ; 1 email non parti, voir Suivi des emails');
    const second = await deplacerParLaRoute(sais, '2098-05-13');
    expect(second.corps.message).toBe('Livraison déplacée au 13 mai 2098 : ce qui y était commandé suit, 2 adhérents prévenus par email');
  });

  it('recale le 2e règlement tant que l\'AMAP le tient, et le dit dans le courriel', async () => {
    const sais = await saison(60);
    const attendu = await commande(sais);
    const secondAttendu = await enDeuxFois(attendu, sais);
    const enMain = await enDeuxFois(await commande(sais), sais, { status: 'RECEIVED' });
    const remis = await enDeuxFois(await commande(sais), sais, { status: 'REMITTED' });
    const virementRecu = await enDeuxFois(await commande(sais, { paymentMethod: 'TRANSFER' }), sais, { status: 'RECEIVED' });

    await deplacerParLaRoute(sais, '2098-05-06');

    const relu = async ({ id }) => prisma.extraContractPayment.findUnique({ where: { id }, select: { dueDate: true, reminderSentAt: true } });
    const nouvelle = new Date('2098-06-05T22:00:00.000Z');
    expect(await relu(secondAttendu)).toEqual({ dueDate: nouvelle, reminderSentAt: null });
    expect(await relu(enMain)).toEqual({ dueDate: nouvelle, reminderSentAt: null });
    for (const garde of [remis, virementRecu]) {
      expect(await relu(garde)).toEqual({ dueDate: garde.dueDate, reminderSentAt: garde.reminderSentAt });
    }
    expect(avisDe(attendu)[0].second.dueDate).toEqual(nouvelle);
    const trace = await prisma.auditLog.findFirst({ where: { action: 'UPDATE_EXTRA_CONTRACT_DATE', targetId: sais.dates[0].id } });
    expect(trace.details).toMatchObject({ secondPayments: 2 });
  });

  it('laisse le 2e règlement quand la date déplacée n\'est pas la première livraison du contrat', async () => {
    const sais = await saison(60, 90);
    const second = await enDeuxFois(await commande(sais), sais);

    await deplacerParLaRoute(sais, '2098-07-01', 1);

    expect((await prisma.extraContractPayment.findUnique({ where: { id: second.id } })).dueDate).toEqual(second.dueDate);
  });

  it('refuse de poser la livraison sur une autre date de la saison, sans rien recaler', async () => {
    const sais = await saison(60, 90);
    await deplacerParLaRoute(sais, '2098-05-06');
    const second = await enDeuxFois(await commande(sais), sais);

    const refus = await deplacerParLaRoute(sais, '2098-05-06', 1);

    expect(refus).toMatchObject({ statut: 409, corps: { error: { message: 'Le 6 mai 2098 est déjà une date de cette saison' } } });
    expect((await prisma.extraContractDate.findUnique({ where: { id: sais.dates[1].id } })).date).toEqual(sais.dates[1].date);
    expect((await prisma.extraContractPayment.findUnique({ where: { id: second.id } })).dueDate).toEqual(second.dueDate);
  });
});
