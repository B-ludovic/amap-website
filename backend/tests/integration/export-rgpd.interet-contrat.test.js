/* L'export RGPD restitue les intérêts pour les contrats œufs et épicerie : la
   sorte, le statut et la date, sans la note interne de l'admin. Par le vrai
   routeur, contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';

import { contratDe } from '../helpers/contrats.js';
const MARQUE = `export-interet-${randomUUID()}`;
const MDP = 'Export-Interet-2026!';
const NOTE_INTERNE = `note-interne-${MARQUE}`;

let adherent;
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
    await prisma.extraContractRequest.deleteMany({ where: { userId: adherent.id } });
    await prisma.user.delete({ where: { id: adherent.id } });
  }
  await prisma.$disconnect();
});

describe('Export RGPD des intérêts pour les contrats œufs et épicerie', () => {
  it('donne le contrat, le statut et la date de chaque intérêt, sans la note de l\'admin', async () => {
    adherent = await prisma.user.create({
      data: {
        email: `${MARQUE}@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Export',
        lastName: 'Intérêt',
        role: 'MEMBER',
        emailVerified: true,
      },
    });

    const oeufs = await prisma.extraContractRequest.create({
      data: {
        userId: adherent.id,
        kind: 'EGGS',
        contractId: await contratDe('EGGS'),
        status: 'IN_PROGRESS',
        adminNotes: NOTE_INTERNE,
        createdAt: new Date('2026-12-02T10:00:00Z'),
      },
    });
    const epicerie = await prisma.extraContractRequest.create({
      data: { userId: adherent.id, kind: 'GROCERY', contractId: await contratDe('GROCERY'), createdAt: new Date('2026-12-05T10:00:00Z') },
    });

    const { jeton } = await appel('POST', '/auth/login', { body: { email: adherent.email, password: MDP } });
    expect(jeton).toBeDefined();

    const { statut, texte } = await appel('GET', '/auth/me/export', { cookie: jeton });
    expect(statut).toBe(200);
    expect(texte).not.toContain(NOTE_INTERNE);

    const { data } = JSON.parse(texte);
    expect(data.extraContractRequests).toEqual([
      { contract: { label: 'Contrat œufs' }, status: 'IN_PROGRESS', createdAt: oeufs.createdAt.toISOString() },
      { contract: { label: 'Contrat épicerie' }, status: 'PENDING', createdAt: epicerie.createdAt.toISOString() },
    ]);
  });
});
