/* Le job de rétention, contre la base de test, face aux commandes des contrats
   œufs et épicerie : un compte supprimé depuis plus de 90 jours part avec ses
   commandes, leurs lignes et leurs règlements ; un compte non vérifié qui en
   porte une est gardé ; la saison, ses dates et ses produits restent. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { runRetentionJob } from '../../src/jobs/dataRetention.job.js';

import { contratDe } from '../helpers/contrats.js';
const MARQUE = `retention-commande-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let debut;
let ferme;
let saison;
let supprime;
let nonVerifie;
const commandes = {};

const compte = (nom, champs) => prisma.user.create({
  data: {
    email: `${MARQUE}-${nom}@example.invalid`,
    password: 'sans-objet',
    firstName: 'Rétention',
    lastName: nom,
    role: 'MEMBER',
    ...champs,
  },
});

const commande = (user, lignes, reglements) => prisma.extraContractOrder.create({
  data: {
    userId: user.id,
    seasonId: saison.id,
    status: 'ACCEPTED',
    paymentCount: reglements.length,
    totalCents: lignes.reduce((total, l) => total + l.quantity * l.unitPriceCents, 0),
    lines: { create: lignes },
    payments: { create: reglements },
  },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  debut = new Date();

  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  saison = await prisma.extraContractSeason.create({
    data: {
      contractId: await contratDe('epicerie'),
      label: `Épicerie ${MARQUE}`,
      producerId: ferme.id,
      chequePayee: 'Ferme',
      dates: { create: [{ date: new Date('2027-06-02T16:00:00Z') }, { date: new Date('2027-09-01T16:00:00Z') }] },
      products: { create: [{ label: 'Produit A', unitPriceCents: 520 }, { label: 'Produit B', unitPriceCents: 300, position: 1 }] },
    },
    include: { dates: { orderBy: { date: 'asc' } }, products: { orderBy: { position: 'asc' } } },
  });
  const [juin, septembre] = saison.dates;
  const [a, b] = saison.products;

  supprime = await compte('supprime', { emailVerified: true, deletedAt: new Date(Date.now() - 91 * JOUR) });
  nonVerifie = await compte('non-verifie', { emailVerified: false, createdAt: new Date(Date.now() - 31 * JOUR) });

  commandes.supprime = await commande(supprime, [
    { productId: a.id, dateId: juin.id, quantity: 3, unitPriceCents: 520 },
    { productId: b.id, dateId: septembre.id, quantity: 1, unitPriceCents: 300 },
  ], [
    { dateId: juin.id, amountCents: 1560, status: 'RECEIVED', receivedAt: new Date() },
    { dateId: septembre.id, amountCents: 300 },
  ]);
  commandes.nonVerifie = await commande(nonVerifie, [
    { productId: a.id, dateId: septembre.id, quantity: 2, unitPriceCents: 520 },
  ], [
    { dateId: septembre.id, amountCents: 1040 },
  ]);

  await runRetentionJob();
});

afterAll(async () => {
  const ids = [supprime?.id, nonVerifie?.id].filter(Boolean);
  await prisma.extraContractPayment.deleteMany({ where: { order: { userId: { in: ids } } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { userId: { in: ids } } } });
  await prisma.extraContractOrder.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.accountArchive.deleteMany({ where: { email: { startsWith: MARQUE } } });
  if (saison) await prisma.extraContractSeason.delete({ where: { id: saison.id } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (debut) {
    await prisma.auditLog.deleteMany({
      where: { adminId: null, action: { in: ['PURGE_USER_DATA', 'RETENTION_JOB_RUN'] }, createdAt: { gte: debut } },
    });
  }
  await prisma.$disconnect();
});

describe('Purge RGPD et commandes des contrats œufs et épicerie', () => {
  it('purge le compte supprimé depuis plus de 90 jours avec sa commande, ses lignes et ses règlements', async () => {
    expect(await prisma.user.findUnique({ where: { id: supprime.id } })).toBeNull();
    expect(await prisma.extraContractOrder.count({ where: { id: commandes.supprime.id } })).toBe(0);
    expect(await prisma.extraContractOrderLine.count({ where: { orderId: commandes.supprime.id } })).toBe(0);
    expect(await prisma.extraContractPayment.count({ where: { orderId: commandes.supprime.id } })).toBe(0);
  });

  it('garde le compte non vérifié qui porte une commande, et sa commande avec son règlement', async () => {
    expect(await prisma.user.findUnique({ where: { id: nonVerifie.id } })).not.toBeNull();
    expect(await prisma.extraContractOrderLine.count({ where: { orderId: commandes.nonVerifie.id } })).toBe(1);
    expect(await prisma.extraContractPayment.count({ where: { orderId: commandes.nonVerifie.id } })).toBe(1);
  });

  it('laisse la saison, ses dates et ses produits', async () => {
    expect(await prisma.extraContractDate.count({ where: { seasonId: saison.id } })).toBe(2);
    expect(await prisma.extraContractProduct.count({ where: { seasonId: saison.id } })).toBe(2);
  });
});
