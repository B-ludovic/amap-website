/* Lettre d'information à l'inscription, par le vrai routeur contre la base de
   test : elle n'est reçue que si la case est cochée, et un compte créé sans
   préciser n'y est pas inscrit. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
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

const MARQUE = `inscription-lettre-${randomUUID()}`;
const comptes = { email: { startsWith: MARQUE } };

let serveur;
let base;

const inscrire = async (suffixe, champs = {}) => {
  const res = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `${MARQUE}-${suffixe}@example.invalid`,
      password: 'Inscription-Lettre-2026!',
      firstName: 'Camille',
      lastName: 'Renard',
      phone: '06 12 34 56 78',
      cguVersion: CGU_VERSION,
      ...champs,
    }),
  });
  return res.status;
};

const lire = (suffixe) => prisma.user.findUnique({
  where: { email: `${MARQUE}-${suffixe}@example.invalid` },
  select: { newsletterOptIn: true },
});

// Le compte se crée après la réponse.
const lettre = async (suffixe) => {
  await attendreQue(() => lire(suffixe), { delaiMs: 5000, intitule: `le compte ${suffixe}` });
  return (await lire(suffixe)).newsletterOptIn;
};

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

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.user.deleteMany({ where: comptes });
  await prisma.$disconnect();
});

describe('Inscription et lettre d\'information', () => {
  it('inscrit à la lettre quand la case est cochée', async () => {
    expect(await inscrire('cochee', { newsletterOptIn: true })).toBe(201);
    expect(await lettre('cochee')).toBe(true);
  });

  it('n\'inscrit pas quand la case est laissée vide', async () => {
    expect(await inscrire('vide', { newsletterOptIn: false })).toBe(201);
    expect(await lettre('vide')).toBe(false);
  });

  it('n\'inscrit pas quand l\'envoi ne dit rien de la lettre', async () => {
    expect(await inscrire('muette')).toBe(201);
    expect(await lettre('muette')).toBe(false);
  });

  it('refuse une valeur qui n\'est pas une case', async () => {
    expect(await inscrire('texte', { newsletterOptIn: 'oui' })).toBe(400);
    expect(await lire('texte')).toBeNull();
  });
});

describe('Valeur par défaut en base', () => {
  it('un compte créé sans préciser n\'est pas inscrit à la lettre', async () => {
    const compte = await prisma.user.create({
      data: { email: `${MARQUE}-base@example.invalid`, password: 'sans-objet', firstName: 'Base', lastName: 'Defaut' },
    });

    expect(compte.newsletterOptIn).toBe(false);
  });
});
