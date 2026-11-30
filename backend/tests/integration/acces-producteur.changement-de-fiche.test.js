/* Paul est rattaché par erreur à la Ferme B au lieu de la Ferme A. L'admin
   change la fiche : Paul reste producteur, sa session sur B tombe, et il
   retrouve la Ferme A à la reconnexion, sans délai de redépôt. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import producerAccessRequestsRoutes from '../../src/routes/producer-access-requests.routes.js';
import producerSpaceRoutes from '../../src/routes/producer-space.routes.js';

const MARQUE = `changement-fiche-${randomUUID()}`;
const MDP = 'Changement-Fiche-2026!';

const ids = { users: [], farms: [] };
let serveur;
let base;
let admin;
let paul;
let fermeA;
let fermeB;
let demande;

async function appel(methode, chemin, { cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  const jeton = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  return { statut: res.status, json, jeton };
}

const connexion = async (email) => {
  const { statut, jeton } = await appel('POST', '/auth/login', { body: { email, password: MDP } });
  if (!jeton) throw new Error(`Connexion impossible pour ${email} (${statut})`);
  return jeton;
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const ferme = async (lettre) => {
    const fiche = await prisma.producer.create({
      data: { name: `Ferme ${lettre} ${MARQUE}`, email: `${MARQUE}-${lettre}@example.invalid` },
    });
    ids.farms.push(fiche.id);
    return fiche;
  };
  fermeA = await ferme('A');
  fermeB = await ferme('B');

  const compte = async (nom, role, champs = {}) => {
    const user = await prisma.user.create({
      data: {
        email: `${MARQUE}-${nom}@example.invalid`,
        password: await bcrypt.hash(MDP, 4),
        firstName: 'Changement',
        lastName: nom,
        role,
        emailVerified: true,
        ...champs,
      },
    });
    ids.users.push(user.id);
    return user;
  };
  admin = await compte('admin', 'ADMIN');
  paul = await compte('paul', 'PRODUCER', { producerId: fermeB.id });
  demande = await prisma.producerAccessRequest.create({
    data: {
      userId: paul.id,
      farmClaim: 'Ferme A, à Saint-Leu',
      status: 'APPROVED',
      previousRole: 'MEMBER',
      producerId: fermeB.id,
      processedAt: new Date(),
      processedBy: admin.id,
    },
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/producer-access-requests', producerAccessRequestsRoutes);
  app.use('/api/producer', producerSpaceRoutes);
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

describe('Changer la fiche d\'un accès accordé par erreur', () => {
  it('rattache Paul à la bonne ferme sans lui retirer l\'accès', async () => {
    const cookieAdmin = await connexion(admin.email);
    const cookiePaulSurB = await connexion(paul.email);
    expect((await appel('GET', '/producer/farm', { cookie: cookiePaulSurB })).json.data.producer.name).toBe(fermeB.name);

    const reponse = await appel('POST', `/producer-access-requests/${demande.id}/reassign`, {
      cookie: cookieAdmin,
      body: { producerId: fermeA.id, password: MDP },
    });

    expect(reponse.statut).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: paul.id }, select: { role: true, producerId: true } }))
      .toEqual({ role: 'PRODUCER', producerId: fermeA.id });

    const demandes = await prisma.producerAccessRequest.findMany({
      where: { userId: paul.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, status: true, producerId: true, previousRole: true, farmClaim: true },
    });
    expect(demandes).toEqual([
      { id: demande.id, status: 'REVOKED', producerId: fermeB.id, previousRole: 'MEMBER', farmClaim: demande.farmClaim },
      { id: expect.any(String), status: 'APPROVED', producerId: fermeA.id, previousRole: 'MEMBER', farmClaim: demande.farmClaim },
    ]);

    expect((await appel('GET', '/producer/farm', { cookie: cookiePaulSurB })).statut).toBe(401);

    const cookiePaul = await connexion(paul.email);
    expect((await appel('GET', '/producer/farm', { cookie: cookiePaul })).json.data.producer.name).toBe(fermeA.name);
    expect((await appel('GET', '/producer-access-requests/me', { cookie: cookiePaul })).json.data.request)
      .toMatchObject({ status: 'APPROVED', nextRequestAt: null });

    const lignes = await prisma.auditLog.findMany({
      where: { adminId: admin.id, details: { path: ['cause'], equals: 'REASSIGN_PRODUCER_ACCESS' } },
      select: { action: true, targetId: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(lignes).toEqual([
      { action: 'REVOKE_PRODUCER_ACCESS', targetId: demande.id },
      { action: 'APPROVE_PRODUCER_ACCESS_REQUEST', targetId: demandes[1].id },
    ]);
  });
});
