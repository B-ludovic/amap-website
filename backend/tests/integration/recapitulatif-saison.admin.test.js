/* Récapitulatif d'une saison pour le producteur, de la route à la base : seules
   les commandes acceptées comptent, un compte supprimé est écarté, le montant
   suit le prix copié sur chaque ligne, et le CSV reprend la grille du contrat. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';
import { errorHandler } from '../../src/middlewares/error.middleware.js';
import seasonsRoutes from '../../src/routes/extra-contract-seasons.routes.js';
import { parisIsoDay } from '../../src/utils/parisDate.js';

import { contratDe } from '../helpers/contrats.js';
const MARQUE = `recapitulatif-${randomUUID()}`;

let serveur;
let base;
let ferme;
let admin;
let rang = 0;
const s = {};

const compte = async (role = 'MEMBER', champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Recap',
      lastName: `Compte${rang}`,
      role,
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

const appel = (chemin, cookie = admin.cookie) => fetch(`${base}${chemin}`, { headers: { cookie } });

const commande = async (status, lignes, champs = {}) => {
  const user = await compte('MEMBER', champs);
  return prisma.extraContractOrder.create({
    data: {
      userId: user.id,
      seasonId: s.saison.id,
      status,
      paymentCount: 1,
      totalCents: lignes.reduce((total, [, , quantity, prix]) => total + quantity * prix, 0),
      lines: { create: lignes.map(([produit, date, quantity, unitPriceCents]) => ({ productId: produit.id, dateId: date.id, quantity, unitPriceCents })) },
    },
  });
};

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte('ADMIN');
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  s.saison = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `Épicerie ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  // Créées dans le désordre : le récapitulatif les range par date.
  s.sept = await prisma.extraContractDate.create({ data: { seasonId: s.saison.id, date: new Date('2091-08-31T22:00:00.000Z') } });
  s.juin = await prisma.extraContractDate.create({ data: { seasonId: s.saison.id, date: new Date('2091-06-05T22:00:00.000Z') } });
  s.octobre = await prisma.extraContractDate.create({ data: { seasonId: s.saison.id, date: new Date('2091-10-30T23:00:00.000Z') } });
  const produit = (label, family, position) => prisma.extraContractProduct.create({
    data: { seasonId: s.saison.id, label, family, unitPriceCents: 250, position },
  });
  s.pates = await produit('2 kg', 'Pâtes sèches', 2);
  s.farine = await produit('1 kg', 'Farine de blé T80', 0);
  s.miel = await produit('Miel', null, 1);

  await commande('ACCEPTED', [[s.farine, s.juin, 3, 250], [s.pates, s.sept, 2, 1400]]);
  // Le prix a changé entre les deux commandes acceptées.
  await commande('ACCEPTED', [[s.farine, s.juin, 1, 275]]);
  await commande('PENDING', [[s.farine, s.juin, 10, 250]]);
  await commande('REJECTED', [[s.miel, s.juin, 5, 900]]);
  await commande('WITHDRAWN', [[s.miel, s.sept, 5, 900]]);
  await commande('ACCEPTED', [[s.farine, s.sept, 7, 250]], { deletedAt: new Date() });
  await commande('PENDING', [[s.farine, s.sept, 7, 250]], { deletedAt: new Date() });
});

afterAll(async () => {
  if (serveur) await new Promise((resolve) => serveur.close(resolve));

  const users = { email: { startsWith: MARQUE } };
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { user: users } } });
  await prisma.extraContractOrder.deleteMany({ where: { user: users } });
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  await prisma.user.deleteMany({ where: users });
  await prisma.$disconnect();
});

describe('Récapitulatif d\'une saison pour le producteur', () => {
  it('reste fermé à un adhérent, et répond 404 à une saison inconnue', async () => {
    const membre = await compte();

    expect((await appel(`/extra-contract-seasons/${s.saison.id}/summary`, membre.cookie)).status).toBe(403);
    expect((await appel(`/extra-contract-seasons/${s.saison.id}/summary/export`, membre.cookie)).status).toBe(403);
    expect((await appel(`/extra-contract-seasons/${randomUUID()}/summary`)).status).toBe(404);
    expect((await appel(`/extra-contract-seasons/${randomUUID()}/summary/export`)).status).toBe(404);
  });

  it('ne compte que les commandes acceptées des comptes vivants, au prix de chaque ligne', async () => {
    const res = await appel(`/extra-contract-seasons/${s.saison.id}/summary`);
    expect(res.status).toBe(200);
    const { data } = await res.json();

    expect(data.season).toMatchObject({
      id: s.saison.id, label: s.saison.label, contract: { slug: 'epicerie', label: 'Contrat épicerie' }, producer: { name: ferme.name },
    });
    expect(data).toMatchObject({ acceptedCount: 2, totalCents: 3825 });
    expect(data).not.toHaveProperty('pendingCount');
    expect(data.dates.map((date) => [date.id, date.totalCents])).toEqual([[s.juin.id, 1025], [s.sept.id, 2800], [s.octobre.id, 0]]);
    expect(data.products).toEqual([
      {
        id: s.farine.id, family: 'Farine de blé T80', label: '1 kg',
        cells: { [s.juin.id]: { quantity: 4, amountCents: 1025 } }, quantity: 4, amountCents: 1025,
      },
      {
        id: s.pates.id, family: 'Pâtes sèches', label: '2 kg',
        cells: { [s.sept.id]: { quantity: 2, amountCents: 2800 } }, quantity: 2, amountCents: 2800,
      },
    ]);
  });

  it('exporte la grille du contrat en CSV lisible par Excel', async () => {
    const res = await appel(`/extra-contract-seasons/${s.saison.id}/summary/export`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="recapitulatif_epicerie_${parisIsoDay()}.csv"`);

    // res.text() retirerait le BOM au décodage : on lit les octets.
    const octets = Buffer.from(await res.arrayBuffer());
    expect([...octets.subarray(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
    expect(octets.subarray(3).toString('utf8').split('\r\n')).toEqual([
      '"Famille";"Produit";"06/06/2091";"01/09/2091";"31/10/2091";"Total";"Montant (€)"',
      '"Farine de blé T80";"1 kg";"4";"0";"0";"4";"10,25"',
      '"Pâtes sèches";"2 kg";"0";"2";"0";"2";"28,00"',
      '"";"Montant de la livraison (€)";"10,25";"28,00";"0,00";"";"38,25"',
    ]);
  });
});
