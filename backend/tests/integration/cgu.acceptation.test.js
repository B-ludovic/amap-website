/* Preuve d'acceptation des CGU, par le vrai routeur contre la base de test :
   l'inscription l'écrit avec sa version, un compte plus ancien la donne à sa
   connexion suivante, la première date reste, l'export RGPD la restitue. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { CGU_VERSION } from '../../src/config/cgu.js';
import { attendreQue } from '../helpers/attente.js';

vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendEmailVerification: vi.fn(async () => ({ success: true })),
    sendAccountAlreadyExists: vi.fn(async () => ({ success: true })),
  },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;

const MARQUE = `cgu-${randomUUID()}`;
const MDP = 'Cgu-Acceptation-2026!';
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const jeton = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  return { statut: res.status, corps: await res.json(), jeton };
}

const inscription = (suffixe, champs = {}) => ({
  email: `${MARQUE}-${suffixe}@example.invalid`,
  password: MDP,
  firstName: 'Camille',
  lastName: 'Renard',
  phone: '06 12 34 56 78',
  ...champs,
});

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
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

describe('Inscription', () => {
  it('enregistre la version acceptée et sa date avec le compte', async () => {
    const avant = new Date();
    const { statut } = await appel('POST', '/auth/register', { body: inscription('inscrite', { cguVersion: CGU_VERSION }) });
    expect(statut).toBe(201);

    // Le compte se crée après la réponse.
    let compte;
    await attendreQue(async () => {
      compte = await prisma.user.findUnique({
        where: { email: `${MARQUE}-inscrite@example.invalid` },
        include: { cguAcceptances: true },
      });
      return compte;
    }, { delaiMs: 5000, intitule: 'le compte' });
    expect(compte.cguAcceptances).toHaveLength(1);
    expect(compte.cguAcceptances[0].version).toBe(CGU_VERSION);
    expect(compte.cguAcceptances[0].acceptedAt.getTime()).toBeGreaterThanOrEqual(avant.getTime() - 1000);
  });

  it('refuse un compte sans acceptation ou avec une version périmée, et ne crée rien', async () => {
    const sans = await appel('POST', '/auth/register', { body: inscription('sans') });
    const perimee = await appel('POST', '/auth/register', { body: inscription('perimee', { cguVersion: '0.9' }) });

    expect(sans).toMatchObject({ statut: 400, corps: { error: { message: 'Acceptez les conditions générales d\'utilisation pour créer votre compte.' } } });
    expect(perimee.statut).toBe(400);
    expect(await prisma.user.count({ where: { email: { in: [`${MARQUE}-sans@example.invalid`, `${MARQUE}-perimee@example.invalid`] } } })).toBe(0);
  });
});

describe('Compte créé avant la case', () => {
  it('apprend à la connexion qu\'il doit accepter, accepte une fois, garde la première date', async () => {
    const ancien = await prisma.user.create({
      data: {
        email: `${MARQUE}-ancien@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Awa',
        lastName: 'Admin',
        phone: '06 00 00 00 00',
        role: 'ADMIN',
        emailVerified: true,
      },
    });

    const connexion = await appel('POST', '/auth/login', { body: { email: ancien.email, password: MDP } });
    expect(connexion.corps.data.user.cguAccepted).toBe(false);
    const cookie = connexion.jeton;
    expect((await appel('GET', '/auth/me', { cookie })).corps.data.user.cguAccepted).toBe(false);

    expect((await appel('POST', '/auth/cgu', { body: { version: CGU_VERSION } })).statut).toBe(401);
    expect((await appel('POST', '/auth/cgu', { cookie, body: { version: '0.9' } })).statut).toBe(400);
    expect(await prisma.cguAcceptance.count({ where: { userId: ancien.id } })).toBe(0);

    expect((await appel('POST', '/auth/cgu', { cookie, body: { version: CGU_VERSION } })).statut).toBe(200);
    const [premiere] = await prisma.cguAcceptance.findMany({ where: { userId: ancien.id } });
    expect((await appel('POST', '/auth/cgu', { cookie, body: { version: CGU_VERSION } })).statut).toBe(200);

    expect(await prisma.cguAcceptance.findMany({ where: { userId: ancien.id } })).toEqual([premiere]);
    expect((await appel('GET', '/auth/me', { cookie })).corps.data.user.cguAccepted).toBe(true);

    const exporte = (await appel('GET', '/auth/me/export', { cookie })).corps.data;
    expect(exporte.cguAcceptances).toEqual([{ version: CGU_VERSION, acceptedAt: premiere.acceptedAt.toISOString() }]);
  });
});
