/* Envois simultanés du même nom dans l'espace producteur, contre la base de
   test : la lecture préalable ne voit pas l'envoi voisin, la contrainte
   (producerId, name) tranche. Une seule ligne passe, chaque autre envoi est
   refusé en doublon et consigné comme tel, jamais en erreur technique. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import authRoutes from '../../src/routes/auth.routes.js';
import producerSpaceRoutes from '../../src/routes/producer-space.routes.js';

const MARQUE = `doublon-${randomUUID()}`;
const MDP = 'Doublon-Producteur-2026!';
const ENVOIS = 6;

let serveur;
let base;
let cookie;
let ferme;
let producteur;

async function appel(methode, chemin, corps) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(corps),
  });
  return { statut: res.status, corps: await res.json() };
}

/* Sans barrière, les envois se sérialisent d'eux-mêmes : chaque lecture voit
   l'écriture d'avant et la course n'a jamais lieu. Ici chaque lecture préalable
   rend son résultat seulement quand toutes ont lu. */
function lecturesSimultanees(n) {
  const lire = prisma.product.findFirst.bind(prisma.product);
  let arrivees = 0;
  let ouvrir;
  const porte = new Promise((resolve) => { ouvrir = resolve; });
  const garde = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`Barrière : ${arrivees} lecture(s) sur ${n}`)), 2000).unref();
  });

  return vi.spyOn(prisma.product, 'findFirst').mockImplementation(async (args) => {
    const resultat = await lire(args);
    arrivees += 1;
    if (arrivees === n) ouvrir();
    await Promise.race([porte, garde]);
    return resultat;
  });
}

const echecs = () => prisma.auditLog.findMany({
  where: { adminId: producteur.id, action: 'FAILED_PRODUCER_SPACE_WRITE' },
  select: { details: true },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}@example.invalid` } });
  producteur = await prisma.user.create({
    data: {
      email: `${MARQUE}-producteur@example.invalid`,
      password: await bcrypt.hash(MDP, 4),
      firstName: 'Doublon',
      lastName: 'Ferme',
      role: 'PRODUCER',
      producerId: ferme.id,
      emailVerified: true,
    },
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.use('/api/producer', producerSpaceRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  const connexion = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: producteur.email, password: MDP }),
  });
  cookie = connexion.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('authToken='));
  if (!cookie) throw new Error(`Connexion du producteur impossible (${connexion.status})`);
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  if (producteur) {
    await prisma.auditLog.deleteMany({ where: { adminId: producteur.id } });
    await prisma.user.delete({ where: { id: producteur.id } });
  }
  if (ferme) {
    await prisma.product.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.$disconnect();
});

describe('Le producteur envoie le même nom plusieurs fois à la fois', () => {
  it('une seule création passe, les autres sont refusées en doublon', async () => {
    await prisma.auditLog.deleteMany({ where: { adminId: producteur.id } });
    const barriere = lecturesSimultanees(ENVOIS);

    const reponses = await Promise.all(Array.from({ length: ENVOIS }, () => appel('POST', '/producer/products', {
      name: 'carottes', seasons: ['AUTUMN'], basketSizes: ['SMALL'],
    })));
    barriere.mockRestore();

    const crees = reponses.filter((r) => r.statut === 201);
    const refuses = reponses.filter((r) => r.statut !== 201);
    expect(crees).toHaveLength(1);
    expect(refuses.map((r) => [r.statut, r.corps.error?.message ?? r.corps.message]))
      .toEqual(Array(ENVOIS - 1).fill([400, '"Carottes" existe déjà dans votre catalogue']));
    expect(await prisma.product.count({ where: { producerId: ferme.id, name: 'Carottes' } })).toBe(1);
    expect((await echecs()).map((e) => e.details.motif)).toEqual(Array(ENVOIS - 1).fill('DOUBLON'));
  });

  it('un seul renommage vers le même nom passe, les autres sont refusés en doublon', async () => {
    const produits = await Promise.all(Array.from({ length: ENVOIS }, (_, i) => prisma.product.create({
      data: { name: `Lot ${i}`, producerId: ferme.id, seasons: ['WINTER'], basketSizes: ['LARGE'] },
    })));
    await prisma.auditLog.deleteMany({ where: { adminId: producteur.id } });
    const barriere = lecturesSimultanees(ENVOIS);

    const reponses = await Promise.all(produits.map((p) => appel('PUT', `/producer/products/${p.id}`, { name: 'courges' })));
    barriere.mockRestore();

    const renommes = reponses.filter((r) => r.statut === 200);
    const refuses = reponses.filter((r) => r.statut !== 200);
    expect(renommes).toHaveLength(1);
    expect(refuses.map((r) => [r.statut, r.corps.error?.message ?? r.corps.message]))
      .toEqual(Array(ENVOIS - 1).fill([400, '"Courges" existe déjà dans votre catalogue']));
    expect(await prisma.product.count({ where: { producerId: ferme.id, name: 'Courges' } })).toBe(1);
    expect((await echecs()).map((e) => e.details.motif)).toEqual(Array(ENVOIS - 1).fill('DOUBLON'));
  });
});
