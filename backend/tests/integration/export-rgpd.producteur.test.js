/* L'export RGPD d'un producteur restitue ses demandes d'accès, chacune avec la
   ferme à laquelle elle l'a rattaché, et sa ferme actuelle, sans la note interne
   de l'admin. Par le vrai routeur, contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';

const MARQUE = `export-producteur-${randomUUID()}`;
const MDP = 'Export-Producteur-2026!';
const NOTE_INTERNE = `note-interne-${MARQUE}`;

const ids = { users: [], farms: [] };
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

const ferme = async (lettre) => {
  const fiche = await prisma.producer.create({
    data: { name: `Ferme ${lettre} ${MARQUE}`, email: `${MARQUE}-${lettre}@example.invalid` },
  });
  ids.farms.push(fiche.id);
  return fiche;
};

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

  await prisma.auditLog.deleteMany({ where: { adminId: { in: ids.users } } });
  await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
  await prisma.producer.deleteMany({ where: { id: { in: ids.farms } } });
  await prisma.$disconnect();
});

describe('Export RGPD d\'un producteur', () => {
  it('nomme la ferme de chaque demande et la ferme actuelle, sans la note de l\'admin', async () => {
    const fermeA = await ferme('A');
    const fermeB = await ferme('B');

    const producteur = await prisma.user.create({
      data: {
        email: `${MARQUE}@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Export',
        lastName: 'Producteur',
        role: 'PRODUCER',
        emailVerified: true,
        producerId: fermeA.id,
      },
    });
    ids.users.push(producteur.id);

    const demande = (champs) => prisma.producerAccessRequest.create({
      data: {
        userId: producteur.id,
        farmClaim: 'Ferme des Hauts, à Cilaos',
        previousRole: 'MEMBER',
        adminNotes: NOTE_INTERNE,
        ...champs,
      },
    });
    // Rattaché d'abord à B par erreur, puis passé sur A.
    const surB = await demande({
      status: 'REVOKED',
      producerId: fermeB.id,
      createdAt: new Date('2026-11-01T10:00:00Z'),
      processedAt: new Date('2026-11-02T10:00:00Z'),
      revokedAt: new Date('2026-11-03T10:00:00Z'),
    });
    const surA = await demande({
      status: 'APPROVED',
      producerId: fermeA.id,
      createdAt: new Date('2026-11-03T10:00:00Z'),
      processedAt: new Date('2026-11-03T10:00:00Z'),
    });

    const { jeton } = await appel('POST', '/auth/login', { body: { email: producteur.email, password: MDP } });
    expect(jeton).toBeDefined();

    const { statut, texte } = await appel('GET', '/auth/me/export', { cookie: jeton });
    expect(statut).toBe(200);
    expect(texte).not.toContain(NOTE_INTERNE);

    const { data } = JSON.parse(texte);
    expect(data.producer).toEqual({ name: fermeA.name });
    expect(data.producerAccessRequests).toEqual([
      {
        farmClaim: surB.farmClaim,
        status: 'REVOKED',
        producer: { name: fermeB.name },
        createdAt: surB.createdAt.toISOString(),
        processedAt: surB.processedAt.toISOString(),
        revokedAt: surB.revokedAt.toISOString(),
      },
      {
        farmClaim: surA.farmClaim,
        status: 'APPROVED',
        producer: { name: fermeA.name },
        createdAt: surA.createdAt.toISOString(),
        processedAt: surA.processedAt.toISOString(),
        revokedAt: null,
      },
    ]);
  });
});
