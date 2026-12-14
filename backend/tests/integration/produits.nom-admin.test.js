/* Un produit créé ou renommé depuis l'admin s'écrit comme ceux du catalogue,
   par le vrai routeur et contre la base de test. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import adminRoutes from '../../src/routes/admin.routes.js';

const MARQUE = `nom-produit-${randomUUID()}`;

let serveur;
let base;
let admin;
let cookie;
let ferme;
let debut;

async function appel(methode, chemin, body) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

const produit = (name) => ({ name, producerId: ferme.id, seasons: ['AUTUMN'], basketSizes: ['SMALL', 'LARGE'] });
const nomsDeLaFerme = async () => (await prisma.product.findMany({ where: { producerId: ferme.id }, orderBy: { name: 'asc' } })).map((p) => p.name);

beforeAll(async () => {
  debut = new Date();
  admin = await prisma.user.create({
    data: {
      email: `${MARQUE}-admin@example.invalid`,
      password: 'inutilise',
      firstName: 'Nom',
      lastName: 'Admin',
      role: 'ADMIN',
      emailVerified: true,
    },
  });
  cookie = `authToken=${jwt.sign({ id: admin.id, tokenVersion: admin.tokenVersion }, process.env.JWT_SECRET)}`;
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}@example.invalid` } });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/admin', adminRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));
  await prisma.auditLog.deleteMany({ where: { createdAt: { gte: debut }, adminId: admin.id } });
  await prisma.product.deleteMany({ where: { producerId: ferme.id } });
  await prisma.producer.deleteMany({ where: { id: ferme.id } });
  await prisma.user.deleteMany({ where: { id: admin.id } });
});

describe('Nom d\'un produit saisi par l\'admin', () => {
  it('prend une majuscule et perd ses espaces en trop, et le doublon se voit malgré la saisie', async () => {
    const creation = await appel('POST', '/admin/products', produit('  pomme   de terre '));
    expect(creation.statut).toBe(201);
    expect(creation.corps.data.product.name).toBe('Pomme de terre');

    const doublon = await appel('POST', '/admin/products', produit('pomme de  terre'));
    expect(doublon.statut).toBe(400);
    expect(await nomsDeLaFerme()).toEqual(['Pomme de terre']);
  });

  it('garde le reste de la saisie au renommage', async () => {
    const { corps } = await appel('POST', '/admin/products', produit('Poireau'));
    const renommage = await appel('PUT', `/admin/products/${corps.data.product.id}`, { name: 'champignon  de Paris' });

    expect(renommage.statut).toBe(200);
    expect((await prisma.product.findUnique({ where: { id: corps.data.product.id } })).name).toBe('Champignon de Paris');
  });

  it('refuse un nom fait d\'espaces, à la création comme au renommage', async () => {
    const avant = await nomsDeLaFerme();

    const creation = await appel('POST', '/admin/products', produit('   '));
    expect(creation).toMatchObject({ statut: 400, corps: { error: { message: 'Nom requis' } } });

    const [premier] = await prisma.product.findMany({ where: { producerId: ferme.id } });
    const renommage = await appel('PUT', `/admin/products/${premier.id}`, { name: '   ' });
    expect(renommage).toMatchObject({ statut: 400, corps: { error: { message: 'Nom requis' } } });

    expect(await nomsDeLaFerme()).toEqual(avant);
  });
});
