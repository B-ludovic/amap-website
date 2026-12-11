/* L'export RGPD restitue les commandes des contrats œufs et épicerie : saison,
   statut, numéro, moyen de règlement, précisions, total, chaque règlement avec
   sa livraison, et chaque ligne avec le prix copié à l'envoi, sans la note
   interne de l'admin. Par le vrai routeur, contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';

import { contratDe } from '../helpers/contrats.js';
const MARQUE = `export-commande-${randomUUID()}`;
const MDP = 'Export-Commande-2026!';
const NOTE_INTERNE = `note-interne-${MARQUE}`;
const NUMERO = `EPI-2027-${randomUUID().slice(0, 8)}`;

let adherent;
let admin;
let ferme;
let saison;
let serveur;
let base;

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const texte = await res.text();
  const jeton = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  return { statut: res.status, texte, jeton };
}

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  if (adherent) {
    await prisma.auditLog.deleteMany({ where: { adminId: adherent.id } });
    await prisma.extraContractPayment.deleteMany({ where: { order: { userId: adherent.id } } });
    await prisma.extraContractOrderLine.deleteMany({ where: { order: { userId: adherent.id } } });
    await prisma.extraContractOrder.deleteMany({ where: { userId: adherent.id } });
    await prisma.user.delete({ where: { id: adherent.id } });
  }
  if (admin) await prisma.user.delete({ where: { id: admin.id } });
  if (saison) await prisma.extraContractSeason.delete({ where: { id: saison.id } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  await prisma.$disconnect();
});

describe('Export RGPD des commandes des contrats œufs et épicerie', () => {
  it('donne chaque commande et ses lignes au prix de l\'envoi, sans la note de l\'admin', async () => {
    adherent = await prisma.user.create({
      data: {
        email: `${MARQUE}@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Export',
        lastName: 'Commande',
        role: 'MEMBER',
        emailVerified: true,
      },
    });
    admin = await prisma.user.create({
      data: { email: `${MARQUE}-admin@example.invalid`, password: 'sans-objet', firstName: 'Admin', lastName: 'Export', role: 'ADMIN' },
    });
    ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
    saison = await prisma.extraContractSeason.create({
      data: {
        kind: 'GROCERY',
        contractId: await contratDe('GROCERY'),
        label: 'Épicerie 2027',
        producerId: ferme.id,
        maxPaymentCount: 2,
        chequePayee: 'Ferme',
        dates: { create: [{ date: new Date('2027-06-02T16:00:00Z') }, { date: new Date('2027-09-01T16:00:00Z') }] },
        products: {
          create: [
            { family: 'Farines', label: 'Produit A', description: '1 kg', unitPriceCents: 560 },
            { family: null, label: 'Produit B', unitPriceCents: 300, position: 1 },
          ],
        },
      },
      include: { dates: { orderBy: { date: 'asc' } }, products: { orderBy: { position: 'asc' } } },
    });
    const [juin, septembre] = saison.dates;
    const [a, b] = saison.products;

    const retiree = await prisma.extraContractOrder.create({
      data: {
        userId: adherent.id,
        seasonId: saison.id,
        status: 'WITHDRAWN',
        paymentCount: 1,
        totalCents: 520,
        createdAt: new Date('2026-12-01T10:00:00Z'),
        lines: { create: { productId: a.id, dateId: juin.id, quantity: 1, unitPriceCents: 520 } },
      },
    });
    const acceptee = await prisma.extraContractOrder.create({
      data: {
        userId: adherent.id,
        seasonId: saison.id,
        number: NUMERO,
        status: 'ACCEPTED',
        paymentCount: 2,
        paymentMethod: 'TRANSFER',
        notes: 'Pâtes : penne',
        adminNotes: NOTE_INTERNE,
        totalCents: 1940,
        processedAt: new Date('2026-12-04T09:00:00Z'),
        processedBy: admin.id,
        createdAt: new Date('2026-12-02T10:00:00Z'),
      },
    });
    for (const ligne of [
      { productId: b.id, dateId: septembre.id, quantity: 2, unitPriceCents: 300 },
      { productId: b.id, dateId: juin.id, quantity: 1, unitPriceCents: 300 },
      { productId: a.id, dateId: juin.id, quantity: 2, unitPriceCents: 520 },
    ]) {
      await prisma.extraContractOrderLine.create({ data: { orderId: acceptee.id, ...ligne } });
    }
    await prisma.extraContractPayment.create({
      data: { orderId: acceptee.id, dueDate: new Date('2027-07-15T10:00:00Z'), amountCents: 600 },
    });
    await prisma.extraContractPayment.create({
      data: {
        orderId: acceptee.id,
        dateId: juin.id,
        amountCents: 1340,
        status: 'RECEIVED',
        receivedAt: new Date('2027-05-28T08:00:00Z'),
        reminderSentAt: new Date('2027-05-03T06:00:00Z'),
      },
    });

    const { jeton } = await appel('POST', '/auth/login', { body: { email: adherent.email, password: MDP } });
    expect(jeton).toBeDefined();

    const { statut, texte } = await appel('GET', '/auth/me/export', { cookie: jeton });
    expect(statut).toBe(200);
    expect(texte).not.toContain(NOTE_INTERNE);
    expect(texte).not.toContain(admin.id);

    const juinIso = juin.date.toISOString();
    const septembreIso = septembre.date.toISOString();
    const { data } = JSON.parse(texte);
    expect(data.extraContractOrders).toEqual([
      {
        number: null,
        status: 'WITHDRAWN',
        paymentCount: 1,
        paymentMethod: 'CHEQUE',
        notes: null,
        totalCents: 520,
        createdAt: retiree.createdAt.toISOString(),
        processedAt: null,
        season: { label: 'Épicerie 2027', contract: { label: 'Contrat épicerie' } },
        payments: [],
        lines: [{ date: juinIso, family: 'Farines', label: 'Produit A', quantity: 1, unitPriceCents: 520 }],
      },
      {
        number: NUMERO,
        status: 'ACCEPTED',
        paymentCount: 2,
        paymentMethod: 'TRANSFER',
        notes: 'Pâtes : penne',
        totalCents: 1940,
        createdAt: acceptee.createdAt.toISOString(),
        processedAt: '2026-12-04T09:00:00.000Z',
        season: { label: 'Épicerie 2027', contract: { label: 'Contrat épicerie' } },
        payments: [
          {
            date: juinIso,
            amountCents: 1340,
            status: 'RECEIVED',
            checkNumber: null,
            receivedAt: '2027-05-28T08:00:00.000Z',
            remittedAt: null,
          },
          {
            date: '2027-07-15T10:00:00.000Z',
            amountCents: 600,
            status: 'EXPECTED',
            checkNumber: null,
            receivedAt: null,
            remittedAt: null,
          },
        ],
        lines: [
          { date: juinIso, family: 'Farines', label: 'Produit A', quantity: 2, unitPriceCents: 520 },
          { date: juinIso, family: null, label: 'Produit B', quantity: 1, unitPriceCents: 300 },
          { date: septembreIso, family: null, label: 'Produit B', quantity: 2, unitPriceCents: 300 },
        ],
      },
    ]);
  });
});
