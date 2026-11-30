/* Changement de rôle croisé avec une approbation : la transaction du test tient
   le compte comme l'approbation et y écrit PRODUCER et la ferme pendant que
   PUT /admin/users/:id/role attend le verrou. Aucun compte ne finit rattaché
   sans le rôle PRODUCER. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import adminRoutes from '../../src/routes/admin.routes.js';

const MARQUE = `role-croise-${randomUUID()}`;
const MDP_ADMIN = 'Role-Croise-Admin-2026!';

const ids = { users: [] };
let serveur;
let base;
let cookieAdmin;
let admin;
let ferme;

async function appel(methode, chemin, body) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookieAdmin && { cookie: cookieAdmin }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, json: await res.json().catch(() => null), res };
}

async function compte(nom, role) {
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${nom}@example.invalid`,
      password: await bcrypt.hash(MDP_ADMIN, 4),
      firstName: 'Croisé',
      lastName: nom,
      role,
      emailVerified: true,
    },
  });
  ids.users.push(user.id);
  return user;
}

// Rend la main quand une autre session attend un verrou tenu par la session `pid`.
async function attendreBlocagePar(pid) {
  const echeance = Date.now() + 5000;
  while (Date.now() < echeance) {
    const [{ n }] = await prisma.$queryRaw`
      SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
    if (n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('La requête n\'a jamais attendu le verrou du compte');
}

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  admin = await compte('admin', 'ADMIN');

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const { res } = await appel('POST', '/auth/login', { email: admin.email, password: MDP_ADMIN });
  cookieAdmin = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  if (!cookieAdmin) throw new Error(`Connexion de l'admin impossible (${res.status})`);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  await prisma.auditLog.deleteMany({ where: { adminId: { in: ids.users } } });
  await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  await prisma.$disconnect();
});

describe('Un changement de rôle attend l\'approbation qui tient le compte', () => {
  it.each(['VOLUNTEER', 'ADMIN'])('vers %s : 409, le compte reste producteur de sa ferme', async (nouveauRole) => {
    const paul = await compte(`paul-${nouveauRole}`, 'MEMBER');
    let requete;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${paul.id} FOR UPDATE`;
      const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;

      requete = appel('PUT', `/admin/users/${paul.id}/role`, { role: nouveauRole, password: MDP_ADMIN });
      await attendreBlocagePar(pid);

      await tx.user.update({ where: { id: paul.id }, data: { role: 'PRODUCER', producerId: ferme.id } });
    }, { timeout: 10000 });

    const reponse = await requete;

    expect(reponse.statut).toBe(409);
    expect(await prisma.user.findUnique({ where: { id: paul.id }, select: { role: true, producerId: true } }))
      .toEqual({ role: 'PRODUCER', producerId: ferme.id });
    expect(await prisma.user.count({
      where: { id: { in: ids.users }, producerId: { not: null }, role: { not: 'PRODUCER' } },
    })).toBe(0);
    expect(await prisma.auditLog.count({
      where: {
        adminId: admin.id,
        action: 'FAILED_PRODUCER_ADMIN_WRITE',
        targetId: paul.id,
        details: { path: ['motif'], equals: 'COMPTE_PRODUCTEUR' },
      },
    })).toBe(1);
  });
});
