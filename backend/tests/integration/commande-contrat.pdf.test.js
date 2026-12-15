/* Le contrat PDF d'une commande épicerie, de la route à la base : l'adhérent
   télécharge le sien une fois validé, jamais celui d'un autre ; l'équipe
   télécharge celui d'une commande de la saison. Chromium remplacé par un faux
   PDF : le HTML rendu reste lu. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { prisma } from '../../src/config/database.js';

import { contratDe } from '../helpers/contrats.js';
const rendus = vi.hoisted(() => []);
vi.mock('../../src/services/contract.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  renderPdf: async (html, { compte, signal } = {}) => {
    rendus.push({ html, compte, signal });
    return Buffer.from('%PDF-factice');
  },
}));

const { errorHandler } = await import('../../src/middlewares/error.middleware.js');
const seasonsRoutes = (await import('../../src/routes/extra-contract-seasons.routes.js')).default;
const extraContractsRoutes = (await import('../../src/routes/extra-contracts.routes.js')).default;

const MARQUE = `commande-pdf-${randomUUID()}`;

let serveur;
let base;
let ferme;
let admin;
let saison;
let autreSaison;
let produit;
let dates;
let rang = 0;

const compte = async (role = 'MEMBER', champs = {}) => {
  rang += 1;
  const user = await prisma.user.create({
    data: {
      email: `${MARQUE}-${rang}@example.invalid`,
      password: 'inutilise',
      firstName: 'Camille',
      lastName: `Pdf${rang}`,
      phone: '06 00 00 00 00',
      address: '1 rue des Lilas 92140 Clamart',
      role,
      emailVerified: true,
      ...champs,
    },
  });
  const jeton = jwt.sign({ id: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return { ...user, cookie: `authToken=${jeton}` };
};

let numero = 0;
const commande = (user, champs = {}) => {
  numero += 1;
  return prisma.extraContractOrder.create({
    data: {
      userId: user.id,
      seasonId: saison.id,
      paymentCount: 2,
      totalCents: 1350,
      status: 'ACCEPTED',
      number: `${MARQUE}-${numero}`,
      processedAt: new Date('2091-05-12T10:00:00Z'),
      ...champs,
      lines: {
        create: [
          { productId: produit.id, dateId: dates[0].id, quantity: 1, unitPriceCents: 450 },
          { productId: produit.id, dateId: dates[1].id, quantity: 2, unitPriceCents: 450 },
        ],
      },
    },
  });
};

async function telecharger(chemin, cookie) {
  rendus.length = 0;
  const res = await fetch(`${base}${chemin}`, { headers: { cookie } });
  const type = res.headers.get('content-type');
  return {
    statut: res.status,
    type,
    disposition: res.headers.get('content-disposition'),
    corps: type?.includes('json') ? await res.json() : await res.text(),
    html: rendus[0]?.html,
    compte: rendus[0]?.compte,
    signal: rendus[0]?.signal,
  };
}

const parAdherent = (cible, user) => telecharger(`/extra-contracts/me/orders/${cible.id}/contract`, user.cookie);
const parEquipe = (cible, sais = saison) => telecharger(`/extra-contract-seasons/${sais.id}/orders/${cible.id}/contract`, admin.cookie);

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/extra-contract-seasons', seasonsRoutes);
  app.use('/api/extra-contracts', extraContractsRoutes);
  app.use(errorHandler);
  serveur = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  base = `http://127.0.0.1:${serveur.address().port}/api`;

  admin = await compte('ADMIN');
  ferme = await prisma.producer.create({
    data: {
      name: `Ferme ${MARQUE}`,
      email: `${MARQUE}-ferme@example.invalid`,
      address: '3 chemin du Test',
      postalCode: '45300',
      city: 'Testville',
    },
  });
  saison = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `Épicerie ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 2, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  autreSaison = await prisma.extraContractSeason.create({
    data: { contractId: await contratDe('epicerie'), label: `Autre ${MARQUE}`, producerId: ferme.id, maxPaymentCount: 1, chequePayee: 'Ferme du test', status: 'CLOSED' },
  });
  dates = [
    await prisma.extraContractDate.create({ data: { seasonId: saison.id, date: new Date('2091-06-05T22:00:00Z') } }),
    await prisma.extraContractDate.create({ data: { seasonId: saison.id, date: new Date('2091-09-04T22:00:00Z') } }),
  ];
  produit = await prisma.extraContractProduct.create({
    data: { seasonId: saison.id, family: 'Confitures', label: 'Confiture de test', description: 'Pot de 350 g', unitPriceCents: 450 },
  });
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

describe('Contrat PDF d\'une commande épicerie', () => {
  it('se télécharge par l\'adhérent sur sa commande acceptée, rempli depuis la base', async () => {
    const camille = await compte();
    const sienne = await commande(camille);

    const reponse = await parAdherent(sienne, camille);

    expect(reponse.statut).toBe(200);
    expect(reponse.type).toBe('application/pdf');
    expect(reponse.disposition).toBe(`attachment; filename="contrat-${sienne.number}.pdf"`);
    expect(reponse.corps).toBe('%PDF-factice');
    expect(reponse.compte).toBe(camille.id);
    expect(reponse.signal).toBeInstanceOf(AbortSignal);
    const texte = reponse.html.replace(/\s+/g, ' ');
    expect(texte).toContain(sienne.number);
    expect(texte).toContain(`Camille ${camille.lastName}`);
    expect(texte).toContain(`Ferme ${MARQUE}`);
    expect(texte).toContain('3 chemin du Test');
    expect(texte).toContain('Du 06/06/2091 au 05/09/2091');
    expect(texte).toContain('Les chèques sont libellés à l\'ordre « Ferme du test »');
    expect(texte).toContain('13,50');
    expect(texte).toContain('12/05/2091');
  });

  it('se télécharge aussi pour un autre contrat, sur le texte de l\'épicerie et avec son type de produits', async () => {
    const lou = await compte();
    const oeufs = await prisma.extraContractSeason.create({
      data: { contractId: await contratDe('oeufs'), label: `Œufs ${MARQUE}`, producerId: ferme.id, chequePayee: 'Ferme du test', status: 'CLOSED' },
    });
    const date = await prisma.extraContractDate.create({ data: { seasonId: oeufs.id, date: new Date('2091-06-05T22:00:00Z') } });
    const boite = await prisma.extraContractProduct.create({ data: { seasonId: oeufs.id, label: 'Six œufs', unitPriceCents: 300 } });
    const sienne = await prisma.extraContractOrder.create({
      data: {
        userId: lou.id, seasonId: oeufs.id, paymentCount: 1, totalCents: 300, status: 'ACCEPTED', number: `${MARQUE}-oeufs`,
        lines: { create: [{ productId: boite.id, dateId: date.id, quantity: 1, unitPriceCents: 300 }] },
      },
    });

    const reponse = await parAdherent(sienne, lou);

    expect(reponse.statut).toBe(200);
    const texte = reponse.html.replace(/\s+/g, ' ');
    expect(texte).toContain('CONTRAT D\'ENGAGEMENT ŒUFS 2091');
    expect(texte).toContain('La distribution des œufs se déroulera');
  });

  it('coche la case du nombre de chèques lu en base, aucune pour un virement', async () => {
    const camille = await compte();
    const parCheques = await commande(camille);
    const parVirements = await commande(camille, { paymentMethod: 'TRANSFER' });

    expect((await parAdherent(parCheques, camille)).html).toMatch(/class="checkbox checked"><\/span>2 chèques/);
    expect((await parAdherent(parVirements, camille)).html).not.toMatch(/class="checkbox checked"/);
  });

  it('reste fermé à un autre adhérent, sans dire que la commande existe', async () => {
    const proprietaire = await compte();
    const curieux = await compte();
    const sienne = await commande(proprietaire);

    const reponse = await parAdherent(sienne, curieux);

    expect(reponse.statut).toBe(404);
    expect(reponse.html).toBeUndefined();
  });

  it.each(['PENDING', 'REJECTED', 'WITHDRAWN'])('n\'existe pas pour une commande %s', async (status) => {
    const membre = await compte();
    const sienne = await commande(membre, { status, number: null, processedAt: null });

    const reponse = await parAdherent(sienne, membre);

    expect(reponse.statut).toBe(409);
    expect(reponse.corps.error.message).toBe('Le contrat se télécharge une fois validé.');
    expect(reponse.html).toBeUndefined();
  });

  it('se télécharge par l\'équipe depuis la saison de la commande', async () => {
    const membre = await compte();
    const sienne = await commande(membre);

    const reponse = await parEquipe(sienne);

    expect(reponse.statut).toBe(200);
    expect(reponse.type).toBe('application/pdf');
    expect(reponse.html).toContain(sienne.number);
    expect(reponse.compte).toBe(admin.id);
    expect(reponse.signal).toBeInstanceOf(AbortSignal);
  });

  it('ne se trouve pas par une autre saison, ni pour un compte supprimé', async () => {
    const membre = await compte();
    const sienne = await commande(membre);
    const parti = await compte('MEMBER', { deletedAt: new Date() });
    const delaisse = await commande(parti);

    expect((await parEquipe(sienne, autreSaison)).statut).toBe(404);
    expect((await parEquipe(delaisse)).statut).toBe(404);
  });

  it('reste fermé à un adhérent par la route de l\'équipe', async () => {
    const membre = await compte();
    const sienne = await commande(membre);

    const reponse = await telecharger(`/extra-contract-seasons/${saison.id}/orders/${sienne.id}/contract`, membre.cookie);

    expect(reponse.statut).toBe(403);
    expect(reponse.html).toBeUndefined();
  });
});
