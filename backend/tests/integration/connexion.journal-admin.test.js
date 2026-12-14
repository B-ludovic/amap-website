/* Connexion : chaque échec entre au journal, chaque connexion d'un ADMIN aussi,
   et l'admin est prévenu par courriel de toute connexion à son compte, ou de
   cinq échecs en une heure. Par le vrai routeur, contre la base de test, le
   service d'envoi réel devant un faux transporteur. */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import cookieParser from 'cookie-parser';
import { prisma } from '../../src/config/database.js';
import { boiteDEnvoi, viderBoite } from '../helpers/boiteDEnvoi.js';
import { attendreQue } from '../helpers/attente.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const authRoutes = (await import('../../src/routes/auth.routes.js')).default;

const MARQUE = `connexion-journal-${randomUUID()}`;
const adresse = (nom) => `${MARQUE}-${nom}@example.invalid`;
const BON = 'Connexion-Journal-2026!';
const HACHAGE = bcrypt.hashSync(BON, 4);
const AVIS = 'Connexion à votre compte administrateur';
const ALERTE = 'Tentatives de connexion à votre compte administrateur';

let serveur;
let base;
let debut;

const compte = (nom, role = 'MEMBER') => prisma.user.create({
  data: { email: adresse(nom), password: HACHAGE, firstName: 'Camille', lastName: nom, role, emailVerified: true },
});

const connecter = async (email, password) => (await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
})).status;

const recus = (to, subject) => boiteDEnvoi.filter((m) => m.to === to && m.subject === subject);
const laisserFiler = () => new Promise((resolve) => setTimeout(resolve, 200));

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  debut = new Date();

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
  await prisma.auditLog.deleteMany({ where: { action: 'FAILED_LOGIN', targetId: null, createdAt: { gte: debut } } });
  await prisma.emailLog.deleteMany({ where: { to: { startsWith: MARQUE } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.$disconnect();
});

describe('Échec de connexion', () => {
  it('entre au journal : compte visé, IP, auteur anonyme', async () => {
    const adherente = await compte('echec');

    expect(await connecter(adherente.email, 'mauvais')).toBe(401);

    const ligne = await prisma.auditLog.findFirst({ where: { action: 'FAILED_LOGIN', targetId: adherente.id } });
    expect(ligne).toMatchObject({ adminId: null, adminEmail: 'anonyme', targetLabel: adherente.email });
    expect(ligne.ipAddress).toBeTruthy();
  });

  it('sur une adresse inconnue, entre au journal sans recopier l\'adresse saisie', async () => {
    const avant = await prisma.auditLog.count({ where: { action: 'FAILED_LOGIN', targetId: null, createdAt: { gte: debut } } });

    expect(await connecter(adresse('inconnue'), 'mauvais')).toBe(401);

    expect(await prisma.auditLog.count({ where: { action: 'FAILED_LOGIN', targetId: null, createdAt: { gte: debut } } })).toBe(avant + 1);
    expect(await prisma.auditLog.count({ where: { targetLabel: adresse('inconnue') } })).toBe(0);
  });

  it('ne prévient pas une adhérente, même après cinq échecs', async () => {
    const adherente = await compte('echecs-adherente');

    for (let i = 0; i < 5; i += 1) await connecter(adherente.email, 'mauvais');
    await laisserFiler();

    expect(boiteDEnvoi.filter((m) => m.to === adherente.email)).toHaveLength(0);
  });
});

describe('Échecs répétés sur un compte ADMIN', () => {
  it('prévient au cinquième échec de l\'heure, une seule fois', async () => {
    const admin = await compte('echecs-admin', 'ADMIN');

    for (let i = 0; i < 4; i += 1) await connecter(admin.email, 'mauvais');
    await laisserFiler();
    expect(recus(admin.email, ALERTE)).toHaveLength(0);

    await connecter(admin.email, 'mauvais');
    await attendreQue(() => recus(admin.email, ALERTE).length === 1, { intitule: 'l\'alerte d\'échecs' });

    await connecter(admin.email, 'mauvais');
    await laisserFiler();
    expect(recus(admin.email, ALERTE)).toHaveLength(1);
  });
});

describe('Connexion réussie', () => {
  it('d\'un ADMIN : entre au journal et le prévient, IP comprise', async () => {
    const admin = await compte('admin', 'ADMIN');

    expect(await connecter(admin.email, BON)).toBe(200);

    const ligne = await prisma.auditLog.findFirst({ where: { action: 'ADMIN_LOGIN', targetId: admin.id } });
    expect(ligne).toMatchObject({ adminId: admin.id, adminEmail: admin.email });
    await attendreQue(() => recus(admin.email, AVIS).length === 1, { intitule: 'l\'avis de connexion' });
    expect(recus(admin.email, AVIS)[0].html).toContain(ligne.ipAddress);
  });

  it('d\'un ADMIN, deux fois de suite : prévenu deux fois', async () => {
    const admin = await compte('admin-deux-fois', 'ADMIN');

    await connecter(admin.email, BON);
    await connecter(admin.email, BON);

    await attendreQue(() => recus(admin.email, AVIS).length === 2, { intitule: 'les deux avis de connexion' });
  });

  it('d\'une adhérente : ni journal ni courriel', async () => {
    const adherente = await compte('adherente');

    expect(await connecter(adherente.email, BON)).toBe(200);
    await laisserFiler();

    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_LOGIN', targetId: adherente.id } })).toBe(0);
    expect(boiteDEnvoi.filter((m) => m.to === adherente.email)).toHaveLength(0);
  });
});
