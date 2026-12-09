/* L'export CSV contre la vraie base : la requête lit le compte des chèques et
   des retraits, la recherche de la liste s'applique, et le journal accepte
   l'action EXPORT_SUBSCRIPTIONS. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import subscriptionsRoutes from '../../src/routes/subscriptions.routes.js';
import { createSubscriptionWithNumber } from '../../src/services/subscriptionNumber.service.js';

const MARQUE = `export-csv-${randomUUID()}`;
const MDP_ADMIN = 'Export-Csv-2026!';
const DATE_D_EFFET = new Date('2095-01-01T00:00:00Z');

let serveur;
let base;
let cookieAdmin;
let admin;
let membre;
let point;
let grille;
let abonnement;

const telecharger = async (chemin) => {
  const res = await fetch(`${base}${chemin}`, { headers: { cookie: cookieAdmin } });
  const texte = await res.text();
  const lignes = texte.replace(/^﻿/, '').split('\r\n').map((l) => l.slice(1, -1).split('";"'));
  const [entete, ...contrats] = lignes;
  return {
    statut: res.status,
    type: res.headers.get('content-type'),
    contrats: contrats.map((ligne) => Object.fromEntries(entete.map((colonne, i) => [colonne, ligne[i]]))),
  };
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  admin = await prisma.user.create({
    data: {
      email: `${MARQUE}-admin@example.invalid`,
      password: await bcrypt.hash(MDP_ADMIN, 4),
      firstName: 'Export',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  membre = await prisma.user.create({
    data: {
      email: `${MARQUE}@example.invalid`,
      password: 'inutilise',
      firstName: 'Export',
      lastName: 'Membre',
      phone: '+33612345678',
      role: 'MEMBER',
    },
  });
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  grille = await prisma.pricingGrid.create({
    data: { smallWeeklyPrice: 20, largeWeeklyPrice: 30, effectiveFrom: DATE_D_EFFET },
  });
  abonnement = await createSubscriptionWithNumber({
    grid: grille,
    data: {
      userId: membre.id,
      type: 'ANNUAL',
      basketSize: 'SMALL',
      pricingType: 'NORMAL',
      status: 'ACTIVE',
      startDate: DATE_D_EFFET,
      endDate: new Date('2095-12-31T22:59:59.999Z'),
      paidAmount: 490,
      pickupLocationId: point.id,
    },
  });
  // Un chèque détenu et un rejeté : les deux se comptent, seul le premier règle.
  await prisma.payment.createMany({
    data: [
      { subscriptionId: abonnement.id, amount: 490, status: 'RECEIVED', receivedAt: DATE_D_EFFET, dueDate: DATE_D_EFFET },
      { subscriptionId: abonnement.id, amount: 490, status: 'FAILED', receivedAt: DATE_D_EFFET, dueDate: DATE_D_EFFET },
    ],
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/subscriptions', subscriptionsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: MDP_ADMIN }),
  });
  cookieAdmin = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  if (!cookieAdmin) throw new Error(`Connexion de l'admin impossible (${res.status})`);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  if (membre) {
    await prisma.payment.deleteMany({ where: { subscription: { userId: membre.id } } });
    await prisma.subscription.deleteMany({ where: { userId: membre.id } });
    await prisma.user.delete({ where: { id: membre.id } });
  }
  if (admin) {
    await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
    await prisma.user.delete({ where: { id: admin.id } });
  }
  if (grille) await prisma.pricingGrid.delete({ where: { id: grille.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  await prisma.$disconnect();
});

describe('Export CSV des abonnements contre la base', () => {
  const attendu = () => ({
    'N° abonnement': abonnement.subscriptionNumber,
    'Nom': 'Membre',
    'Téléphone': '\'+33612345678',
    'Panier': 'Petit',
    'Début': '01/01/2095',
    'Fin': '31/12/2095',
    'Point de retrait': `Point ${MARQUE}`,
    'Prix (€)': '980,00',
    'Réglé (€)': '490,00',
    'Reste dû (€)': '490,00',
    'Règlements': '2',
    'Retraits restants': '49',
  });

  it('la fiche sort son contrat', async () => {
    const { statut, type, contrats } = await telecharger(`/subscriptions/${abonnement.id}/export`);

    expect(statut).toBe(200);
    expect(type).toBe('text/csv; charset=utf-8');
    expect(contrats).toEqual([expect.objectContaining(attendu())]);
  });

  it('la liste applique la recherche', async () => {
    const { statut, contrats } = await telecharger(`/subscriptions/export?search=${MARQUE}`);

    expect(statut).toBe(200);
    expect(contrats).toEqual([expect.objectContaining(attendu())]);
  });

  it('chaque export laisse sa ligne au journal', async () => {
    const lignes = await prisma.auditLog.findMany({
      where: { adminId: admin.id, action: 'EXPORT_SUBSCRIPTIONS' },
      orderBy: { createdAt: 'asc' },
    });

    expect(lignes.map((l) => [l.targetId, l.details.count])).toEqual([
      [abonnement.id, 1],
      [null, 1],
    ]);
  });
});
