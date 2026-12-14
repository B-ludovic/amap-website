/* Un admin retire le second facteur d'un autre compte (téléphone perdu, ou
   téléphone d'un intrus) : son mot de passe est exigé, les sessions du compte
   tombent, le journal et un courriel le disent. Le sien ne se retire pas par
   là. Par les vrais routeurs, contre la base de test. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import cookieParser from 'cookie-parser';
import * as OTPAuth from 'otpauth';
import { prisma } from '../../src/config/database.js';
import { boiteDEnvoi, viderBoite } from '../helpers/boiteDEnvoi.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;
const adminRoutes = (await import('../../src/routes/admin.routes.js')).default;
const { chiffrer, empreinteCodeSecours } = await import('../../src/services/totp.service.js');

const MARQUE = `retrait-admin-${randomUUID()}`;
const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;
const MDP = 'Retrait-Admin-2026!';
const HACHAGE = bcrypt.hashSync(MDP, 4);
const SECRET = new OTPAuth.Secret({ size: 20 }).base32;

let serveur;
let base;

async function appel(methode, chemin, { cookies = [], body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookies.length && { cookie: cookies.join('; ') }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const poses = Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(';')[0]).map((c) => [c.split('=')[0], c]));
  return { statut: res.status, corps: await res.json(), poses };
}

const compte = (nom, { role = 'ADMIN', totp = false } = {}) => prisma.user.create({
  data: {
    email: adresse(nom), password: HACHAGE, firstName: 'Camille', lastName: nom, role, emailVerified: true,
    ...(totp && {
      totpSecret: chiffrer(SECRET),
      totpEnabledAt: new Date(),
      totpRecoveryCodes: { create: [{ codeHash: empreinteCodeSecours('AAAAA-BBBBB') }] },
    }),
  },
});

const session = async (user) => {
  const motDePasse = await appel('POST', '/auth/login', { body: { email: user.email, password: MDP } });
  if (motDePasse.poses.authToken) return motDePasse.poses.authToken;

  const code = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(SECRET), digits: 6, period: 30 }).generate();
  return (await appel('POST', '/auth/login/totp', { cookies: [motDePasse.poses.totpPending], body: { code } })).poses.authToken;
};

const retirer = (cible, cookie, body = { password: MDP }) => appel('DELETE', `/admin/users/${cible.id}/totp`, { cookies: [cookie], body });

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

beforeEach(() => {
  viderBoite();
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.auditLog.deleteMany({ where: { targetLabel: { startsWith: MARQUE } } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

describe('Retrait par un autre admin', () => {
  it('exige le mot de passe de l\'admin, et journalise le refus', async () => {
    const cible = await compte('cible-sans-mdp', { totp: true });
    const admin = await session(await compte('admin-sans-mdp'));

    const { statut } = await retirer(cible, admin, {});

    expect(statut).toBe(403);
    expect((await prisma.user.findUnique({ where: { id: cible.id } })).totpEnabledAt).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { action: 'FAILED_ACCOUNT_REAUTH', targetId: cible.id } })).toBe(1);
  });

  it('retire tout, ferme les sessions du compte, journalise et prévient en nommant l\'admin', async () => {
    const cibleCompte = await compte('cible', { totp: true });
    const sessionCible = await session(cibleCompte);
    const auteur = await compte('auteur');
    const admin = await session(auteur);
    expect((await appel('GET', '/auth/me', { cookies: [sessionCible] })).statut).toBe(200);

    const { statut } = await retirer(cibleCompte, admin);

    expect(statut).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: cibleCompte.id } })).toMatchObject({ totpSecret: null, totpEnabledAt: null, totpLastStep: null });
    expect(await prisma.totpRecoveryCode.count({ where: { userId: cibleCompte.id } })).toBe(0);
    expect((await appel('GET', '/auth/me', { cookies: [sessionCible] })).statut).toBe(401);
    expect(await prisma.auditLog.findFirst({ where: { action: 'TOTP_RESET_BY_ADMIN', targetId: cibleCompte.id } }))
      .toMatchObject({ adminId: auteur.id, targetType: 'USER' });
    const avis = boiteDEnvoi.filter((m) => m.to === cibleCompte.email && m.subject === 'Double authentification désactivée');
    expect(avis).toHaveLength(1);
    expect(avis[0].html).toContain(`Camille ${auteur.lastName}, administrateur`);
  });

  it('après le retrait, le mot de passe seul rouvre le compte', async () => {
    const cible = await compte('cible-reouverte', { totp: true });
    await retirer(cible, await session(await compte('admin-reouverture')));

    const { poses, corps } = await appel('POST', '/auth/login', { body: { email: cible.email, password: MDP } });

    expect(corps.data.totpRequired).toBeUndefined();
    expect(poses.authToken).toBeTruthy();
  });
});

describe('Ce qui ne passe pas par là', () => {
  it('son propre second facteur', async () => {
    const admin = await compte('soi-meme', { totp: true });

    const { statut } = await retirer(admin, await session(admin));

    expect(statut).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: admin.id } })).totpEnabledAt).toBeTruthy();
  });

  it('un compte sans second facteur', async () => {
    const cible = await compte('sans-facteur');

    const { statut } = await retirer(cible, await session(await compte('admin-sans-facteur')));

    expect(statut).toBe(409);
  });

  it('un adhérent', async () => {
    const cible = await compte('cible-adherent', { totp: true });

    const { statut } = await retirer(cible, await session(await compte('adherent', { role: 'MEMBER' })));

    expect(statut).toBe(403);
    expect((await prisma.user.findUnique({ where: { id: cible.id } })).totpEnabledAt).toBeTruthy();
  });
});
