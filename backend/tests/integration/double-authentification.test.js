/* Double authentification des admins, par le vrai routeur contre la base de
   test : activation confirmée par un premier code, connexion en deux étapes,
   code déjà servi refusé, codes de secours à usage unique, plafond de codes
   refusés par compte, retrait. Le service d'envoi réel tourne devant un faux
   transporteur. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import cookieParser from 'cookie-parser';
import * as OTPAuth from 'otpauth';
import { prisma } from '../../src/config/database.js';
import { boiteDEnvoi, viderBoite } from '../helpers/boiteDEnvoi.js';
import { attendreQue } from '../helpers/attente.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;

const MARQUE = `double-auth-${randomUUID()}`;
const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;
const MDP = 'Double-Auth-2026!';
const HACHAGE = bcrypt.hashSync(MDP, 4);

let serveur;
let base;

async function appel(methode, chemin, { cookies = [], body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', ...(cookies.length && { cookie: cookies.join('; ') }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const poses = Object.fromEntries(res.headers.getSetCookie()
    .map((c) => c.split(';')[0])
    .map((c) => [c.split('=')[0], c]));
  return { statut: res.status, corps: await res.json(), poses };
}

const compte = (nom, role = 'ADMIN') => prisma.user.create({
  data: { email: adresse(nom), password: HACHAGE, firstName: 'Camille', lastName: nom, role, emailVerified: true },
});

const generateur = (secret) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1' });
const codeDe = (secret) => generateur(secret).generate();
const codeFaux = (secret) => {
  const valides = [-30000, 0, 30000].map((d) => generateur(secret).generate({ timestamp: Date.now() + d }));
  return ['000000', '111111', '222222', '333333'].find((c) => !valides.includes(c));
};

// Le pas déjà servi est oublié : le code courant redevient utilisable.
const oublierDernierPas = (user) => prisma.user.update({ where: { id: user.id }, data: { totpLastStep: null } });

const seConnecter = async (user) => (await appel('POST', '/auth/login', { body: { email: user.email, password: MDP } })).poses.authToken;

async function activer(user) {
  const session = await seConnecter(user);
  const { corps: { data: { secret } } } = await appel('POST', '/auth/totp/setup', { cookies: [session], body: { password: MDP } });
  const active = await appel('POST', '/auth/totp/enable', { cookies: [session], body: { code: codeDe(secret) } });
  return { secret, session: active.poses.authToken, codes: active.corps.data.recoveryCodes, ancienne: session };
}

const etapeMotDePasse = (user) => appel('POST', '/auth/login', { body: { email: user.email, password: MDP } });

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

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

describe('Activation', () => {
  it('demande le mot de passe avant de fabriquer un secret', async () => {
    const admin = await compte('sans-mdp');
    const session = await seConnecter(admin);

    const { statut } = await appel('POST', '/auth/totp/setup', { cookies: [session], body: {} });

    expect(statut).toBe(403);
    expect((await prisma.user.findUnique({ where: { id: admin.id } })).totpSecret).toBeNull();
  });

  it('reste fermée à un adhérent', async () => {
    const adherente = await compte('adherente', 'MEMBER');
    const session = await seConnecter(adherente);

    const { statut } = await appel('POST', '/auth/totp/setup', { cookies: [session], body: { password: MDP } });

    expect(statut).toBe(403);
  });

  it('montre un QR code et garde le secret chiffré, en attente du premier code', async () => {
    const admin = await compte('qr');
    const session = await seConnecter(admin);

    const { statut, corps } = await appel('POST', '/auth/totp/setup', { cookies: [session], body: { password: MDP } });

    expect(statut).toBe(200);
    expect(corps.data.qrCode).toMatch(/^data:image\/png;base64,/);
    expect(corps.data.otpauthUrl).toContain('otpauth://totp/');
    const enBase = await prisma.user.findUnique({ where: { id: admin.id } });
    expect(enBase.totpSecret).toBeTruthy();
    expect(enBase.totpSecret).not.toContain(corps.data.secret);
    expect(enBase.totpEnabledAt).toBeNull();
  });

  it('refuse un mauvais premier code', async () => {
    const admin = await compte('mauvais-premier');
    const session = await seConnecter(admin);
    const { corps } = await appel('POST', '/auth/totp/setup', { cookies: [session], body: { password: MDP } });

    const { statut } = await appel('POST', '/auth/totp/enable', { cookies: [session], body: { code: codeFaux(corps.data.secret) } });

    expect(statut).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: admin.id } })).totpEnabledAt).toBeNull();
  });

  it('confirmée, rend dix codes de secours, ferme les autres sessions, journalise et prévient', async () => {
    const admin = await compte('active');

    const { session, codes, ancienne } = await activer(admin);

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect((await appel('GET', '/auth/me', { cookies: [ancienne] })).statut).toBe(401);
    expect((await appel('GET', '/auth/me', { cookies: [session] })).corps.data.user.totpEnabledAt).toBeTruthy();
    const empreintes = (await prisma.totpRecoveryCode.findMany({ where: { userId: admin.id } })).map((c) => c.codeHash);
    expect(empreintes).toHaveLength(10);
    expect(empreintes.some((e) => codes.includes(e))).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: 'TOTP_ENABLED', targetId: admin.id } })).toBe(1);
    expect(boiteDEnvoi.filter((m) => m.to === admin.email && m.subject === 'Double authentification activée')).toHaveLength(1);
  });
});

describe('Connexion en deux étapes', () => {
  let admin;
  let secret;
  let codes;

  beforeAll(async () => {
    admin = await compte('connexion');
    ({ secret, codes } = await activer(admin));
  });

  it('le mot de passe seul n\'ouvre pas de session, et prévient l\'admin que le code a été demandé', async () => {
    const { statut, corps, poses } = await etapeMotDePasse(admin);

    expect(statut).toBe(200);
    expect(corps.data.totpRequired).toBe(true);
    expect(poses.authToken).toBeUndefined();
    expect(poses.totpPending).toBeTruthy();
    await attendreQue(() => boiteDEnvoi.some((m) => m.to === admin.email && m.html.includes('code de votre application')), { intitule: 'l\'avis de connexion' });
  });

  it('le jeton d\'étape glissé à la place de la session est refusé', async () => {
    const { poses } = await etapeMotDePasse(admin);
    const deguise = poses.totpPending.replace('totpPending=', 'authToken=');

    expect((await appel('GET', '/auth/me', { cookies: [deguise] })).statut).toBe(401);
  });

  it('le bon code ouvre la session et la journalise', async () => {
    await oublierDernierPas(admin);
    const { poses } = await etapeMotDePasse(admin);

    const fin = await appel('POST', '/auth/login/totp', { cookies: [poses.totpPending], body: { code: codeDe(secret) } });

    expect(fin.statut).toBe(200);
    expect(fin.poses.authToken).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_LOGIN', targetId: admin.id } })).toBeGreaterThanOrEqual(1);
  });

  it('un code déjà servi est refusé', async () => {
    await oublierDernierPas(admin);
    const code = codeDe(secret);
    const premiere = await etapeMotDePasse(admin);
    expect((await appel('POST', '/auth/login/totp', { cookies: [premiere.poses.totpPending], body: { code } })).statut).toBe(200);

    const seconde = await etapeMotDePasse(admin);
    const rejeu = await appel('POST', '/auth/login/totp', { cookies: [seconde.poses.totpPending], body: { code } });

    expect(rejeu.statut).toBe(401);
    expect(rejeu.poses.authToken).toBeUndefined();
  });

  it('sans étape de mot de passe, le code ne mène nulle part', async () => {
    const { statut, corps } = await appel('POST', '/auth/login/totp', { body: { code: codeDe(secret) } });

    expect(statut).toBe(401);
    expect(corps.error.code).toBe('TOTP_STEP_EXPIRED');
  });

  it('un code de secours sert une fois, quelle que soit sa casse', async () => {
    const secours = codes[0].toLowerCase().replace('-', ' ');

    const premiere = await etapeMotDePasse(admin);
    expect((await appel('POST', '/auth/login/totp', { cookies: [premiere.poses.totpPending], body: { recoveryCode: secours } })).statut).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'TOTP_RECOVERY_CODE_USED', targetId: admin.id } })).toBe(1);

    const seconde = await etapeMotDePasse(admin);
    expect((await appel('POST', '/auth/login/totp', { cookies: [seconde.poses.totpPending], body: { recoveryCode: secours } })).statut).toBe(401);
  });
});

describe('Codes refusés', () => {
  it('cinq refus en un quart d\'heure ferment l\'étape du code, même au bon code', async () => {
    const admin = await compte('plafond');
    const { secret } = await activer(admin);
    await oublierDernierPas(admin);
    const { poses } = await etapeMotDePasse(admin);

    for (let i = 0; i < 5; i += 1) {
      const { statut } = await appel('POST', '/auth/login/totp', { cookies: [poses.totpPending], body: { code: codeFaux(secret) } });
      expect(statut).toBe(401);
    }
    const bon = await appel('POST', '/auth/login/totp', { cookies: [poses.totpPending], body: { code: codeDe(secret) } });

    expect(bon.statut).toBe(429);
    expect(await prisma.auditLog.count({ where: { action: 'FAILED_TOTP', targetId: admin.id } })).toBe(5);
  });
});

describe('Retrait', () => {
  it('refuse sans le bon code, puis retire tout avec lui', async () => {
    const admin = await compte('retrait');
    const { secret, session } = await activer(admin);
    await oublierDernierPas(admin);

    const refuse = await appel('POST', '/auth/totp/disable', { cookies: [session], body: { password: MDP, code: codeFaux(secret) } });
    expect(refuse.statut).toBe(403);
    expect((await prisma.user.findUnique({ where: { id: admin.id } })).totpEnabledAt).toBeTruthy();

    viderBoite();
    const retire = await appel('POST', '/auth/totp/disable', { cookies: [session], body: { password: MDP, code: codeDe(secret) } });

    expect(retire.statut).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: admin.id } })).toMatchObject({ totpSecret: null, totpEnabledAt: null, totpLastStep: null });
    expect(await prisma.totpRecoveryCode.count({ where: { userId: admin.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'TOTP_DISABLED', targetId: admin.id } })).toBe(1);
    expect(boiteDEnvoi.filter((m) => m.to === admin.email && m.subject === 'Double authentification désactivée')).toHaveLength(1);
    expect((await etapeMotDePasse(admin)).poses.authToken).toBeTruthy();
  });
});
