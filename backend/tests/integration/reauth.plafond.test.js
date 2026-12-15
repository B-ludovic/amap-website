/* Dix refus d'invite de mot de passe en quinze minutes, toutes invites confondues,
   et le compte ne peut plus en essayer : même le bon mot de passe est refusé
   jusqu'à la fin de la fenêtre. Compté par compte, sur le journal d'audit. Par
   les vrais routeurs, contre la base de test ; l'invite éprouvée est le retrait
   du second facteur d'un autre compte. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import cookieParser from 'cookie-parser';
import * as OTPAuth from 'otpauth';
import { readFileSync } from 'node:fs';
import { prisma } from '../../src/config/database.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;
const adminRoutes = (await import('../../src/routes/admin.routes.js')).default;
const { chiffrer } = await import('../../src/services/totp.service.js');
const { REFUS_D_INVITE } = await import('../../src/services/reauth.service.js');

// Écrites en dur : retirer l'une d'elles de REFUS_D_INVITE doit faire échouer le test.
const AUTRES_INVITES = ['FAILED_PAYMENT_REAUTH', 'FAILED_EXTRA_CONTRACT_PAYMENT_REAUTH', 'FAILED_EXTRA_CONTRACT_ORDER_REAUTH', 'FAILED_EXTRA_CONTRACT_REOPEN_REAUTH'];

const MARQUE = `reauth-plafond-${randomUUID()}`;
const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;
const MDP = 'Reauth-Plafond-2026!';
const HACHAGE = bcrypt.hashSync(MDP, 4);
const SECRET = new OTPAuth.Secret({ size: 20 }).base32;
const MINUTE = 60 * 1000;

let serveur;
let base;

async function appel(methode, chemin, { cookies = [], body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookies.length && { cookie: cookies.join('; ') }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const poses = Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(';')[0]).map((c) => [c.split('=')[0], c]));
  const corps = await res.json();
  return { statut: res.status, message: corps.error?.message ?? corps.message, poses };
}

const compte = (nom, { totp = false } = {}) => prisma.user.create({
  data: {
    email: adresse(nom), password: HACHAGE, firstName: 'Camille', lastName: nom, role: 'ADMIN', emailVerified: true,
    ...(totp && { totpSecret: chiffrer(SECRET), totpEnabledAt: new Date() }),
  },
});

const session = async (user) => (await appel('POST', '/auth/login', { body: { email: user.email, password: MDP } })).poses.authToken;

const retirer = (cible, cookie, password) => appel('DELETE', `/admin/users/${cible.id}/totp`, { cookies: [cookie], body: { password } });

const secondFacteurActif = async (user) => Boolean((await prisma.user.findUnique({ where: { id: user.id } })).totpEnabledAt);

const refusSemes = (auteur, n, { action = 'FAILED_ACCOUNT_REAUTH', ilYa = MINUTE } = {}) => prisma.auditLog.createMany({
  data: Array.from({ length: n }, () => ({
    adminId: auteur.id, adminEmail: auteur.email, action, severity: 'CRITICAL',
    targetLabel: `${MARQUE}-seme`, createdAt: new Date(Date.now() - ilYa),
  })),
});

const refusDe = (auteur) => prisma.auditLog.count({ where: { adminId: auteur.id, action: 'FAILED_ACCOUNT_REAUTH' } });

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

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
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  const comptes = await prisma.user.findMany({ where: { email: { startsWith: MARQUE } }, select: { id: true } });
  await prisma.auditLog.deleteMany({
    where: { OR: [{ adminId: { in: comptes.map((c) => c.id) } }, { targetLabel: { startsWith: MARQUE } }] },
  });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

describe('Plafond des refus d\'invite de mot de passe', () => {
  it('après dix mauvais mots de passe, refuse aussi le bon, sans comparer ni journaliser', async () => {
    const cible = await compte('cible-essais', { totp: true });
    const voleur = await compte('admin-essais');
    const cookie = await session(voleur);

    for (let essai = 1; essai <= 10; essai += 1) {
      expect((await retirer(cible, cookie, `faux-${essai}`)).statut).toBe(403);
    }
    const bloque = await retirer(cible, cookie, MDP);

    expect(bloque.statut).toBe(429);
    expect(bloque.message).toBe('Trop de tentatives, réessayez dans 15 minutes.');
    expect(await secondFacteurActif(cible)).toBe(true);
    expect(await refusDe(voleur)).toBe(10);
  });

  it('laisse passer le bon mot de passe après neuf refus', async () => {
    const cible = await compte('cible-neuf', { totp: true });
    const admin = await compte('admin-neuf');
    await refusSemes(admin, 9);

    expect((await retirer(cible, await session(admin), MDP)).statut).toBe(200);
    expect(await secondFacteurActif(cible)).toBe(false);
  });

  it('compte les refus de toutes les invites, chèques et épicerie compris', async () => {
    const cible = await compte('cible-toutes', { totp: true });
    const admin = await compte('admin-toutes');
    await refusSemes(admin, 6);
    for (const action of AUTRES_INVITES) await refusSemes(admin, 1, { action });

    expect((await retirer(cible, await session(admin), MDP)).statut).toBe(429);
  });

  it('compte toute action de refus d\'invite déclarée dans le schéma', () => {
    const schema = readFileSync(new URL('../../prisma/schema.prisma', import.meta.url), 'utf8');
    const actions = schema.match(/enum AuditAction \{([^}]*)\}/)[1].match(/\b[A-Z_]+_REAUTH\b/g);

    expect([...REFUS_D_INVITE].sort()).toEqual([...actions].sort());
  });

  it('compte encore les refus de quatorze minutes et demie, plus ceux de quinze et demie', async () => {
    const cible = await compte('cible-fenetre', { totp: true });
    const recent = await compte('admin-fenetre-recent');
    const ancien = await compte('admin-fenetre-ancien');
    await refusSemes(recent, 10, { ilYa: 14.5 * MINUTE });
    await refusSemes(ancien, 10, { ilYa: 15.5 * MINUTE });

    expect((await retirer(cible, await session(recent), MDP)).statut).toBe(429);
    expect((await retirer(cible, await session(ancien), MDP)).statut).toBe(200);
  });

  it('ne compte pas les refus d\'un autre compte', async () => {
    const cible = await compte('cible-autre', { totp: true });
    const admin = await compte('admin-autre');
    await refusSemes(await compte('admin-voisin'), 10);

    expect((await retirer(cible, await session(admin), MDP)).statut).toBe(200);
  });
});
