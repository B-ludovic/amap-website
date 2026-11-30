/* L'export RGPD d'un producteur restitue sa demande d'accès et sa ferme, sans la
   note interne de l'admin. Par le vrai routeur, contre la base de test. */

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
  it('contient la demande d\'accès et la ferme rattachée, sans la note de l\'admin', async () => {
    const ferme = await prisma.producer.create({
      data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` },
    });
    ids.farms.push(ferme.id);

    const producteur = await prisma.user.create({
      data: {
        email: `${MARQUE}@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Export',
        lastName: 'Producteur',
        role: 'PRODUCER',
        emailVerified: true,
        producerId: ferme.id,
      },
    });
    ids.users.push(producteur.id);

    const demande = await prisma.producerAccessRequest.create({
      data: {
        userId: producteur.id,
        farmClaim: 'Ferme des Hauts, à Cilaos',
        status: 'APPROVED',
        previousRole: 'MEMBER',
        producerId: ferme.id,
        adminNotes: NOTE_INTERNE,
        processedAt: new Date(),
      },
    });

    const { jeton } = await appel('POST', '/auth/login', { body: { email: producteur.email, password: MDP } });
    expect(jeton).toBeDefined();

    const { statut, texte } = await appel('GET', '/auth/me/export', { cookie: jeton });
    expect(statut).toBe(200);
    expect(texte).not.toContain(NOTE_INTERNE);

    const { data } = JSON.parse(texte);
    expect(data.producer).toEqual({ name: ferme.name });
    expect(data.producerAccessRequests).toEqual([{
      farmClaim: demande.farmClaim,
      status: 'APPROVED',
      createdAt: demande.createdAt.toISOString(),
      processedAt: demande.processedAt.toISOString(),
      revokedAt: null,
    }]);
  });
});
