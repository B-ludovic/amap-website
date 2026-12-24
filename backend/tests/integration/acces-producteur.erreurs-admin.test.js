/* Une erreur de l'admin ne bloque pas le producteur : un mauvais rattachement se
   corrige en changeant de fiche, une révocation se rétablit, un refus se rouvre,
   chaque fois sans le délai de redépôt de trente jours. Par les vrais routeurs,
   contre la base de test. */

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
import { boiteDEnvoi } from '../helpers/boiteDEnvoi.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const MARQUE = `erreurs-admin-${randomUUID()}`;
const MDP = 'Erreurs-Admin-2026!';

const ids = { users: [], farms: [] };
let serveur;
let base;
let admin;
let cookieAdmin;
let fermeA;
let fermeB;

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

const geste = (id, action, body = {}) => appel('POST', `/producer-access-requests/${id}/${action}`, {
  cookie: cookieAdmin,
  body: { password: MDP, ...body },
});

const compte = async (nom, role, champs = {}) => {
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${nom}@example.invalid`,
      password: await bcrypt.hash(MDP, 4),
      firstName: 'Erreur',
      lastName: nom,
      role,
      emailVerified: true,
      ...champs,
    },
  });
  ids.users.push(user.id);
  return user;
};

const accesAccorde = (user, producerId) => prisma.producerAccessRequest.create({
  data: {
    userId: user.id,
    farmClaim: 'Ferme A, à Saint-Leu',
    status: 'APPROVED',
    previousRole: 'MEMBER',
    producerId,
    processedAt: new Date(),
    processedBy: admin.id,
  },
});

const etatDu = (user) => prisma.user.findUnique({ where: { id: user.id }, select: { role: true, producerId: true } });
const sujetsRecusPar = (user) => boiteDEnvoi.filter((m) => m.to === user.email).map((m) => m.subject);
const nomDeLaFerme = async (cookie) => (await appel('GET', '/producer/farm', { cookie })).json.data.producer.name;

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
  admin = await compte('admin', 'ADMIN');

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

  cookieAdmin = await connexion(admin.email);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  await prisma.auditLog.deleteMany({ where: { adminId: { in: ids.users } } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
  await prisma.producer.deleteMany({ where: { id: { in: ids.farms } } });
  await prisma.$disconnect();
});

describe('Une erreur de l\'admin ne bloque pas le producteur', () => {
  it('rattaché à la mauvaise ferme : la fiche change, l\'accès reste', async () => {
    const paul = await compte('paul', 'PRODUCER', { producerId: fermeB.id });
    const demande = await accesAccorde(paul, fermeB.id);
    const cookiePaulSurB = await connexion(paul.email);
    expect(await nomDeLaFerme(cookiePaulSurB)).toBe(fermeB.name);

    expect((await geste(demande.id, 'reassign', { producerId: fermeA.id })).statut).toBe(200);

    expect(await etatDu(paul)).toEqual({ role: 'PRODUCER', producerId: fermeA.id });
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
    expect(await nomDeLaFerme(cookiePaul)).toBe(fermeA.name);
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
    expect(sujetsRecusPar(paul)).toEqual(['Votre espace producteur est ouvert']);
    expect(boiteDEnvoi.find((m) => m.to === paul.email).html).toContain(`<strong>${fermeA.name}</strong>`);
  });

  it('révoqué par erreur : bloqué trente jours, puis rétabli sur sa ferme', async () => {
    const pierre = await compte('pierre', 'PRODUCER', { producerId: fermeA.id });
    const demande = await accesAccorde(pierre, fermeA.id);

    expect((await geste(demande.id, 'revoke')).statut).toBe(200);
    const cookieMembre = await connexion(pierre.email);
    const redepot = await appel('POST', '/producer-access-requests', { cookie: cookieMembre, body: { farmClaim: 'Ferme A' } });
    expect(redepot.statut).toBe(409);

    expect((await geste(demande.id, 'restore')).statut).toBe(200);

    expect(await etatDu(pierre)).toEqual({ role: 'PRODUCER', producerId: fermeA.id });
    const cookiePierre = await connexion(pierre.email);
    expect(await nomDeLaFerme(cookiePierre)).toBe(fermeA.name);
    expect((await appel('GET', '/producer-access-requests/me', { cookie: cookiePierre })).json.data.request)
      .toMatchObject({ status: 'APPROVED', nextRequestAt: null });
    expect(await prisma.auditLog.count({
      where: { adminId: admin.id, action: 'RESTORE_PRODUCER_ACCESS', targetId: demande.id },
    })).toBe(1);
    expect(sujetsRecusPar(pierre)).toEqual(['Votre accès producteur a été retiré', 'Votre espace producteur est ouvert']);
  });

  it('refusé par erreur : bloqué trente jours, puis la demande rouverte s\'accorde', async () => {
    const julie = await compte('julie', 'MEMBER');
    const cookieJulie = await connexion(julie.email);
    expect((await appel('POST', '/producer-access-requests', { cookie: cookieJulie, body: { farmClaim: 'Ferme A' } })).statut).toBe(201);
    const demande = await prisma.producerAccessRequest.findFirst({ where: { userId: julie.id } });

    expect((await geste(demande.id, 'reject')).statut).toBe(200);
    expect((await appel('POST', '/producer-access-requests', { cookie: cookieJulie, body: { farmClaim: 'Ferme A' } })).statut).toBe(409);

    expect((await geste(demande.id, 'reopen')).statut).toBe(200);
    expect((await appel('GET', '/producer-access-requests/me', { cookie: cookieJulie })).json.data.request)
      .toMatchObject({ status: 'PENDING', nextRequestAt: null });

    expect((await geste(demande.id, 'approve', { producerId: fermeA.id })).statut).toBe(200);
    expect(await etatDu(julie)).toEqual({ role: 'PRODUCER', producerId: fermeA.id });
    expect(await prisma.auditLog.count({
      where: { adminId: admin.id, action: 'REOPEN_PRODUCER_ACCESS_REQUEST', targetId: demande.id },
    })).toBe(1);
    expect(sujetsRecusPar(julie)).toEqual(['Réponse à votre demande d\'accès producteur', 'Votre espace producteur est ouvert']);
  });
});
