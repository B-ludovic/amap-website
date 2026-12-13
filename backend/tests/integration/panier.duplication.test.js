/* Dupliquer un panier, par le vrai routeur et contre la base de test : les
   produits, leurs formules et le mot de la semaine passent dans le panier d'un
   autre mercredi, en brouillon. La copie remplit le brouillon vide du jeudi et
   garde son mot ; une semaine qui a déjà des produits, ou qui est publiée,
   refuse la copie. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import { getIsoWeekParts } from '../../src/services/weeklyBasketGenerator.service.js';
import weeklyBasketsRoutes from '../../src/routes/weekly-baskets.routes.js';

const MARQUE = `duplication-${randomUUID()}`;
const ORIGINE = '2032-03-03';

let serveur;
let base;
let admin;
let origine;
let produits;

async function appel(chemin, body) {
  const res = await fetch(`${base}${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: admin.cookie },
    body: JSON.stringify(body),
  });
  return { statut: res.status, corps: await res.json() };
}

const dupliquer = (distributionDate) => appel(`/weekly-baskets/${origine.id}/duplicate`, { distributionDate });

const midi = (jour) => new Date(`${jour}T12:00:00Z`);

const panier = (jour, champs = {}) => prisma.weeklyBasket.create({
  data: { ...getIsoWeekParts(midi(jour)), distributionDate: midi(jour), season: 'WINTER', isPublished: false, ...champs },
});

const semaine = (jour) => prisma.weeklyBasket.findUnique({
  where: { year_weekNumber: getIsoWeekParts(midi(jour)) },
  include: { items: { orderBy: [{ customProductName: 'asc' }, { productId: 'asc' }] } },
});

const contenu = (items) => items
  .map(({ productId, customProductName, basketSizes }) => ({ productId, customProductName, basketSizes }))
  .sort((a, b) => `${a.productId}${a.customProductName}`.localeCompare(`${b.productId}${b.customProductName}`));

let attendu;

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

  const user = await prisma.user.create({
    data: { email: `${MARQUE}-admin@example.invalid`, password: 'inutilise', firstName: 'Copie', lastName: 'Admin', role: 'ADMIN', emailVerified: true },
  });
  admin = { ...user, cookie: `authToken=${jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET)}` };

  const ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  produits = {
    poireau: await prisma.product.create({ data: { producerId: ferme.id, name: 'Poireau', seasons: ['WINTER'] } }),
    kale: await prisma.product.create({ data: { producerId: ferme.id, name: 'Chou kale', seasons: ['WINTER'], basketSizes: ['LARGE'] } }),
    // Arrêté depuis : il n'est plus à l'étal, il se recopie quand même.
    courge: await prisma.product.create({ data: { producerId: ferme.id, name: 'Courge', seasons: ['WINTER'], isActive: false } }),
  };

  origine = await panier(ORIGINE, {
    notes: 'Le mot de la semaine',
    isPublished: true,
    items: {
      create: [
        { productId: produits.poireau.id, basketSizes: ['SMALL', 'LARGE'] },
        { productId: produits.kale.id, basketSizes: ['LARGE'] },
        { productId: produits.courge.id, basketSizes: ['SMALL'] },
        { customProductName: 'Miel', basketSizes: ['LARGE'] },
      ],
    },
  });
  attendu = contenu((await semaine(ORIGINE)).items);
});

afterAll(async () => {
  const paniers = await prisma.weeklyBasket.findMany({
    where: { distributionDate: { gte: midi('2032-03-01'), lte: midi('2032-04-30') } },
    select: { id: true },
  });
  await prisma.weeklyBasket.deleteMany({ where: { id: { in: paniers.map((p) => p.id) } } });
  await prisma.product.deleteMany({ where: { producerId: produits.poireau.producerId } });
  await prisma.producer.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await prisma.auditLog.deleteMany({ where: { adminId: admin.id } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await new Promise((resolve) => serveur.close(resolve));
});

describe('Dupliquer un panier', () => {
  it('recopie produits, formules et mot dans une semaine libre, en brouillon', async () => {
    const { statut, corps } = await dupliquer('2032-03-10');

    expect(statut).toBe(201);
    const copie = await semaine('2032-03-10');
    expect(corps.data.id).toBe(copie.id);
    expect(copie).toMatchObject({ isPublished: false, notes: 'Le mot de la semaine', distributionDate: midi('2032-03-10') });
    expect(contenu(copie.items)).toEqual(attendu);
    expect(contenu((await semaine(ORIGINE)).items)).toEqual(attendu);

    const trace = await prisma.auditLog.findFirst({ where: { adminId: admin.id, targetId: copie.id } });
    expect(trace).toMatchObject({ action: 'CREATE_WEEKLY_BASKET', details: { duplicatedFrom: origine.id } });
  });

  it('remplit le brouillon vide du jeudi et garde son mot', async () => {
    const brouillon = await panier('2032-03-17', { notes: 'Mot écrit sur le brouillon' });

    const { statut, corps } = await dupliquer('2032-03-17');

    expect(statut).toBe(200);
    expect(corps.data.id).toBe(brouillon.id);
    const copie = await semaine('2032-03-17');
    expect(copie.notes).toBe('Mot écrit sur le brouillon');
    expect(contenu(copie.items)).toEqual(attendu);

    const trace = await prisma.auditLog.findFirst({ where: { adminId: admin.id, targetId: brouillon.id } });
    expect(trace).toMatchObject({ action: 'UPDATE_WEEKLY_BASKET' });
  });

  it('donne au brouillon sans mot celui de l\'origine', async () => {
    await panier('2032-03-24', { notes: '   ' });

    await dupliquer('2032-03-24');

    expect((await semaine('2032-03-24')).notes).toBe('Le mot de la semaine');
  });

  it('refuse une semaine qui a déjà des produits, sans y toucher', async () => {
    await panier('2032-03-31', { items: { create: [{ customProductName: 'Persil' }] } });

    const { statut, corps } = await dupliquer('2032-03-31');

    expect(statut).toBe(409);
    expect(corps.error.message).toBe('La semaine du mercredi 31 mars 2032 a déjà son panier : modifiez celui-là, ou supprimez-le d\'abord.');
    expect((await semaine('2032-03-31')).items.map((i) => i.customProductName)).toEqual(['Persil']);
  });

  it('refuse une semaine publiée, même vide', async () => {
    await panier('2032-04-07', { isPublished: true });

    const { statut } = await dupliquer('2032-04-07');

    expect(statut).toBe(409);
    expect((await semaine('2032-04-07')).items).toHaveLength(0);
  });

  it('refuse de se recopier sur lui-même', async () => {
    const { statut } = await dupliquer(ORIGINE);

    expect(statut).toBe(409);
    expect(contenu((await semaine(ORIGINE)).items)).toEqual(attendu);
  });

  it('ne laisse passer qu\'une de deux copies qui arrivent ensemble sur le même brouillon', async () => {
    const brouillon = await panier('2032-04-14');

    /* Le test tient le brouillon le temps que les deux copies arrivent : sans ce
       chevauchement forcé, la première finit avant que la seconde commence. */
    let relacher;
    const tenu = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "WeeklyBasket" WHERE id = ${brouillon.id} FOR UPDATE`;
      await new Promise((resolve) => { relacher = resolve; });
    });
    while (!relacher) await new Promise((resolve) => setTimeout(resolve, 10));

    const copies = Promise.all([dupliquer('2032-04-14'), dupliquer('2032-04-14')]);
    await new Promise((resolve) => setTimeout(resolve, 500));
    relacher();
    await tenu;

    const statuts = (await copies).map((r) => r.statut).sort();
    expect(statuts).toEqual([200, 409]);
    expect((await semaine('2032-04-14')).items).toHaveLength(attendu.length);
  });
});
