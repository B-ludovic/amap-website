/* L'étal d'un panier, par le vrai routeur et contre la base de test : seules les
   fermes réelles présentes ce mercredi y entrent, avec leurs produits actifs,
   rangés par saison ; un même produit n'entre pas deux fois dans le panier. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import { CATALOG_PRODUCER_EMAIL } from '../../src/config/catalogue.js';
import { getIsoWeekParts } from '../../src/services/weeklyBasketGenerator.service.js';
import weeklyBasketsRoutes from '../../src/routes/weekly-baskets.routes.js';

const MARQUE = `etal-${randomUUID()}`;
// Un mercredi d'hiver : ses voisines sont l'automne et le printemps.
const MERCREDI = new Date('2031-01-15T12:00:00Z');

let serveur;
let base;
let admin;
let membre;
let panier;
const fermes = {};

const compte = async (role) => {
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${role}@example.invalid`,
      password: 'inutilise',
      firstName: 'Étal',
      lastName: role,
      role,
      emailVerified: true,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

async function appel(methode, chemin, { cookie = admin.cookie, body } = {}) {
  const res = await fetch(`${base}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { statut: res.status, corps: await res.json() };
}

const ferme = (cle, champs = {}) => prisma.producer.create({
  data: { name: `${cle} ${MARQUE}`, email: `${MARQUE}-${cle}@example.invalid`, ...champs },
});

const produit = (fermeId, name, seasons, champs = {}) => prisma.product.create({
  data: { producerId: fermeId, name, seasons, ...champs },
});

const lesNotres = (farms) => farms.filter((farm) => farm.name.endsWith(MARQUE));

const groupes = (farm) => farm.groups.map((group) => [group.kind, group.products.map((p) => p.name)]);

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

  admin = await compte('ADMIN');
  membre = await compte('MEMBER');

  fermes.reelle = await ferme('Ferme des Prés');
  fermes.vide = await ferme('Ferme Basse');
  fermes.exemple = await ferme('Ferme exemple', { isExample: true });
  fermes.exempleAbsente = await ferme('Ferme exemple absente', { isExample: true });
  fermes.eteinte = await ferme('Ferme éteinte', { isActive: false });
  fermes.absente = await ferme('Ferme absente');
  fermes.catalogue = await prisma.producer.create({
    data: { name: `Catalogue ${MARQUE}`, email: CATALOG_PRODUCER_EMAIL, isActive: true },
  });

  const r = fermes.reelle.id;
  await produit(r, 'Poireau', ['WINTER'], { basketSizes: ['LARGE'] });
  await produit(r, 'Carotte', ['AUTUMN', 'WINTER']);
  await produit(r, 'Radis', ['SPRING']);
  await produit(r, 'Échalote', ['AUTUMN']);
  await produit(r, 'Céleri', ['AUTUMN']);
  await produit(r, 'Tomate', ['SUMMER']);
  await produit(r, 'Persil', []);
  await produit(r, 'Courge', ['WINTER'], { isActive: false });
  await produit(r, 'Navet', ['WINTER'], { deletedAt: new Date() });
  await produit(r, 'Betterave', ['WINTER'], { isExample: true });
  for (const cle of ['exemple', 'exempleAbsente', 'eteinte', 'absente', 'catalogue']) {
    await produit(fermes[cle].id, 'Chou', ['WINTER']);
  }

  await prisma.producerAbsence.create({
    data: { producerId: fermes.absente.id, startDate: new Date('2031-01-12'), endDate: new Date('2031-01-15') },
  });
  await prisma.producerAbsence.create({
    data: { producerId: fermes.exempleAbsente.id, startDate: new Date('2031-01-15'), endDate: new Date('2031-01-20') },
  });

  panier = await prisma.weeklyBasket.create({
    data: { ...getIsoWeekParts(MERCREDI), distributionDate: MERCREDI, season: 'WINTER', isPublished: false },
  });
});

afterAll(async () => {
  const ids = Object.values(fermes).map((f) => f.id);
  await prisma.weeklyBasket.deleteMany({ where: { id: panier.id } });
  await prisma.product.deleteMany({ where: { producerId: { in: ids } } });
  await prisma.producer.deleteMany({ where: { id: { in: ids } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: MARQUE } } });
  await new Promise((resolve) => serveur.close(resolve));
});

describe('L\'étal d\'un panier', () => {
  it('ne montre que les fermes réelles présentes ce mercredi, rangées par nom', async () => {
    const { statut, corps } = await appel('GET', `/weekly-baskets/${panier.id}/stall`);

    expect(statut).toBe(200);
    expect(lesNotres(corps.data.farms).map((farm) => farm.name)).toEqual([
      `Ferme Basse ${MARQUE}`,
      `Ferme des Prés ${MARQUE}`,
    ]);
  });

  it('range les produits actifs d\'une ferme : saison du mercredi, voisines, puis le reste', async () => {
    const { corps } = await appel('GET', `/weekly-baskets/${panier.id}/stall`);
    const [basse, pres] = lesNotres(corps.data.farms);

    expect(corps.data).toMatchObject({ season: 'WINTER', neighbours: ['AUTUMN', 'SPRING'] });
    expect(basse.groups).toEqual([]);
    expect(groupes(pres)).toEqual([
      ['SEASON', ['Carotte', 'Poireau']],
      ['NEIGHBOURS', ['Céleri', 'Échalote', 'Radis']],
      ['REST', ['Persil', 'Tomate']],
    ]);
    expect(pres.groups[0].products[1]).toMatchObject({ name: 'Poireau', basketSizes: ['LARGE'], seasons: ['WINTER'] });
  });

  it('nomme les fermes réelles absentes, pas les fermes d\'exemple', async () => {
    const { corps } = await appel('GET', `/weekly-baskets/${panier.id}/stall`);

    expect(corps.data.absentFarms.filter((name) => name.endsWith(MARQUE))).toEqual([`Ferme absente ${MARQUE}`]);
  });

  it('refuse un panier inconnu et un compte qui n\'est pas admin', async () => {
    const inconnu = await appel('GET', `/weekly-baskets/${randomUUID()}/stall`);
    const refus = await appel('GET', `/weekly-baskets/${panier.id}/stall`, { cookie: membre.cookie });

    expect(inconnu).toMatchObject({ statut: 404, corps: { error: { message: 'Panier hebdomadaire introuvable' } } });
    expect(refus.statut).toBe(403);
  });
});

describe('Un produit n\'entre qu\'une fois dans le panier', () => {
  it('refuse le second ajout du même produit, et le reprend une fois retiré', async () => {
    const poireau = await prisma.product.findFirst({ where: { producerId: fermes.reelle.id, name: 'Poireau' } });
    const ajouter = () => appel('POST', `/weekly-baskets/${panier.id}/products`, { body: { productId: poireau.id, basketSizes: ['LARGE'] } });

    const premier = await ajouter();
    const second = await ajouter();
    expect(premier.statut).toBe(201);
    expect(second).toMatchObject({ statut: 409, corps: { error: { message: 'Ce produit est déjà dans le panier.' } } });
    expect(await prisma.weeklyBasketItem.count({ where: { weeklyBasketId: panier.id, productId: poireau.id } })).toBe(1);

    await appel('DELETE', `/weekly-baskets/${panier.id}/products/${premier.corps.data.id}`);
    expect((await ajouter()).statut).toBe(201);
  });

  it('laisse écrire deux fois le même nom à la main', async () => {
    const ajouter = () => appel('POST', `/weekly-baskets/${panier.id}/products`, { body: { customProductName: 'Miel' } });

    expect((await ajouter()).statut).toBe(201);
    expect((await ajouter()).statut).toBe(201);
  });
});

describe('Un nom écrit à la main', () => {
  it('prend une majuscule à l\'ajout comme à la modification, le reste tel que tapé', async () => {
    const ajout = await appel('POST', `/weekly-baskets/${panier.id}/products`, {
      body: { customProductName: '  radis   noir ', basketSizes: ['SMALL'] },
    });
    expect(ajout.statut).toBe(201);
    expect(ajout.corps.data.customProductName).toBe('Radis noir');

    const modif = await appel('PUT', `/weekly-baskets/${panier.id}/products/${ajout.corps.data.id}`, {
      body: { customProductName: 'champignon de Paris', basketSizes: ['SMALL'] },
    });
    expect(modif.statut).toBe(200);
    const enBase = await prisma.weeklyBasketItem.findUnique({ where: { id: ajout.corps.data.id } });
    expect(enBase.customProductName).toBe('Champignon de Paris');
  });
});
