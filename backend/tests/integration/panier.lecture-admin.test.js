/* La liste des paniers et la lecture d'un panier par son id rendent les
   brouillons, leur mot et les compteurs d'envoi : réservées à l'équipe. Les
   pages publiques passent par /current et /previous, qui restent ouvertes. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import { getIsoWeekParts } from '../../src/services/weeklyBasketGenerator.service.js';
import weeklyBasketsRoutes from '../../src/routes/weekly-baskets.routes.js';

const MARQUE = `lecture-${randomUUID()}`;
const MERCREDI = new Date('2032-02-18T12:00:00Z');
const MOT = `Mot du brouillon ${MARQUE}`;

let serveur;
let base;
let ferme;
let brouillon;
const comptes = {};

const compte = async (role, champs = {}) => {
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${role}@example.invalid`,
      password: 'inutilise',
      firstName: 'Lecture',
      lastName: role,
      role,
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return `authToken=${jeton}`;
};

async function appel(chemin, cookie) {
  const res = await fetch(`${base}${chemin}`, { headers: cookie ? { cookie } : {} });
  return { statut: res.status, texte: await res.text() };
}

const chemins = () => [
  ['la liste des brouillons', '/weekly-baskets?published=false'],
  ['un brouillon par son id', `/weekly-baskets/${brouillon.id}`],
];

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/weekly-baskets', weeklyBasketsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  ferme = await prisma.producer.create({
    data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` },
  });
  comptes.ADMIN = await compte('ADMIN');
  comptes.MEMBER = await compte('MEMBER');
  comptes.VOLUNTEER = await compte('VOLUNTEER');
  comptes.PRODUCER = await compte('PRODUCER', { producerId: ferme.id });

  brouillon = await prisma.weeklyBasket.create({
    data: {
      ...getIsoWeekParts(MERCREDI),
      distributionDate: MERCREDI,
      season: 'WINTER',
      isPublished: false,
      notes: MOT,
    },
  });
});

afterAll(async () => {
  await prisma.weeklyBasket.deleteMany({ where: { id: brouillon.id } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.producer.deleteMany({ where: { id: ferme.id } });
  await new Promise((resolve) => serveur.close(resolve));
});

describe('Lecture des paniers réservée à l\'équipe', () => {
  it.each(['MEMBER', 'VOLUNTEER', 'PRODUCER'])('refuse à un compte %s la liste et la lecture par id', async (role) => {
    for (const [, chemin] of chemins()) {
      const { statut, texte } = await appel(chemin, comptes[role]);
      expect(statut, chemin).toBe(403);
      expect(texte).not.toContain(MOT);
    }
  });

  it('refuse sans connexion', async () => {
    for (const [, chemin] of chemins()) {
      expect((await appel(chemin)).statut, chemin).toBe(401);
    }
  });

  it('sert l\'admin : le brouillon et son mot dans la liste comme par son id', async () => {
    for (const [, chemin] of chemins()) {
      const { statut, texte } = await appel(chemin, comptes.ADMIN);
      expect(statut, chemin).toBe(200);
      expect(texte).toContain(MOT);
    }
  });

  it.each(['/weekly-baskets/current', '/weekly-baskets/previous'])('laisse %s ouvert sans connexion', async (chemin) => {
    expect((await appel(chemin)).statut).toBe(200);
  });
});
