/* Archive de cinq ans, contre la base de test : un compte purgé qui a eu un
   contrat laisse une fiche (nom, courriel, CGU, contrats, règlements), effacée
   cinq ans après la plus tardive de sa suppression et de la fin de son dernier
   contrat ; un compte sans contrat n'en laisse pas ; une fiche échue part. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { runRetentionJob } from '../../src/jobs/dataRetention.job.js';
import { contratDe } from '../helpers/contrats.js';

const MARQUE = `retention-archive-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;
const TELEPHONE = '0600000042';
const ADRESSE = '42 chemin de la Preuve';

let debut;
let point;
let ferme;
let saison;
let echue;
let enCours;
const comptes = {};

const ilYA = (jours) => new Date(Date.now() - jours * JOUR);
const dansCinqAns = (date) => {
  const fin = new Date(date);
  fin.setUTCFullYear(fin.getUTCFullYear() + 5);
  return fin;
};
const ficheDe = (nom) => prisma.accountArchive.findMany({ where: { email: `${MARQUE}-${nom}@example.invalid` } });

const compte = (nom, champs) => prisma.user.create({
  data: {
    email: `${MARQUE}-${nom}@example.invalid`,
    password: 'sans-objet',
    firstName: 'Archive',
    lastName: nom,
    role: 'MEMBER',
    emailVerified: true,
    phone: TELEPHONE,
    address: ADRESSE,
    ...champs,
  },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  debut = new Date();

  const grille = await prisma.pricingGrid.findFirst();
  point = await prisma.pickupLocation.create({
    data: { name: `Point ${MARQUE}`, address: '1 rue du Test', city: 'Paris', postalCode: '75001' },
  });
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  saison = await prisma.extraContractSeason.create({
    data: {
      contractId: await contratDe('epicerie'),
      label: `Épicerie ${MARQUE}`,
      producerId: ferme.id,
      chequePayee: 'Ferme',
      dates: { create: [{ date: ilYA(200) }, { date: ilYA(120) }] },
      products: { create: [{ label: 'Lentilles', family: 'Légumineuses', unitPriceCents: 450 }] },
    },
    include: { dates: { orderBy: { date: 'asc' } }, products: true },
  });
  const [premiere, seconde] = saison.dates;
  const [lentilles] = saison.products;

  // Supprimé par l'équipe en plein abonnement : la fin du contrat compte plus que la suppression.
  comptes.abonne = await compte('abonne', {
    deletedAt: ilYA(91),
    cguAcceptances: { create: [{ version: '1.0', acceptedAt: ilYA(400) }, { version: '1.1', acceptedAt: ilYA(100) }] },
    subscriptions: {
      create: [{
        subscriptionNumber: `${MARQUE}-abo`,
        type: 'ANNUAL',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        status: 'ACTIVE',
        startDate: ilYA(150),
        endDate: new Date(Date.now() + 200 * JOUR),
        price: 600,
        paidAmount: 300,
        deliveredWeeks: 49,
        pricingGridId: grille.id,
        pickupLocationId: point.id,
        payments: {
          create: [
            { amount: 300, checkNumber: 'CHQ-0001', dueDate: ilYA(150), status: 'REMITTED' },
            { amount: 300, checkNumber: 'CHQ-0002', dueDate: ilYA(30), status: 'RECEIVED' },
          ],
        },
      }],
    },
  });

  comptes.commande = await compte('commande', { deletedAt: ilYA(91) });
  const commande = (status) => prisma.extraContractOrder.create({
    data: {
      userId: comptes.commande.id,
      seasonId: saison.id,
      status,
      paymentCount: 1,
      totalCents: 1350,
      lines: { create: [
        { productId: lentilles.id, dateId: premiere.id, quantity: 2, unitPriceCents: 450 },
        { productId: lentilles.id, dateId: seconde.id, quantity: 1, unitPriceCents: 450 },
      ] },
      payments: { create: [{ dateId: premiere.id, amountCents: 1350, checkNumber: 'CHQ-0003', status: 'REMITTED' }] },
    },
  });
  await commande('ACCEPTED');
  await commande('REJECTED');

  comptes.sansContrat = await compte('sans-contrat', {
    deletedAt: ilYA(91),
    cguAcceptances: { create: [{ version: '1.0' }] },
    extraContractRequests: { create: [{ contractId: await contratDe('oeufs') }] },
  });
  await prisma.extraContractOrder.create({
    data: {
      userId: comptes.sansContrat.id,
      seasonId: saison.id,
      status: 'REJECTED',
      paymentCount: 1,
      totalCents: 450,
      lines: { create: [{ productId: lentilles.id, dateId: premiere.id, quantity: 1, unitPriceCents: 450 }] },
    },
  });

  comptes.recent = await compte('recent', {
    deletedAt: ilYA(30),
    subscriptions: {
      create: [{
        subscriptionNumber: `${MARQUE}-recent`,
        type: 'DISCOVERY',
        basketSize: 'SMALL',
        pricingType: 'NORMAL',
        status: 'EXPIRED',
        startDate: ilYA(200),
        endDate: ilYA(100),
        price: 150,
        deliveredWeeks: 12,
        pricingGridId: grille.id,
        pickupLocationId: point.id,
      }],
    },
  });

  const fiche = (nom, eraseAfter) => prisma.accountArchive.create({
    data: { firstName: 'Archive', lastName: nom, email: `${MARQUE}-${nom}@example.invalid`, deletedAt: ilYA(2000), eraseAfter, content: {} },
  });
  echue = await fiche('echue', ilYA(1));
  enCours = await fiche('en-cours', new Date(Date.now() + JOUR));

  await runRetentionJob();
});

afterAll(async () => {
  const ids = Object.values(comptes).map(({ id }) => id);
  await prisma.payment.deleteMany({ where: { subscription: { userId: { in: ids } } } });
  await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
  await prisma.extraContractPayment.deleteMany({ where: { order: { userId: { in: ids } } } });
  await prisma.extraContractOrderLine.deleteMany({ where: { order: { userId: { in: ids } } } });
  await prisma.extraContractOrder.deleteMany({ where: { userId: { in: ids } } });
  await prisma.extraContractRequest.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.accountArchive.deleteMany({ where: { email: { startsWith: MARQUE } } });
  if (saison) await prisma.extraContractSeason.delete({ where: { id: saison.id } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (point) await prisma.pickupLocation.delete({ where: { id: point.id } });
  if (debut) {
    await prisma.auditLog.deleteMany({
      where: { adminId: null, action: { in: ['PURGE_USER_DATA', 'RETENTION_JOB_RUN'] }, createdAt: { gte: debut } },
    });
  }
  await prisma.$disconnect();
});

describe('Un compte purgé qui a eu un abonnement laisse une fiche', () => {
  it('purge le compte et écrit une seule fiche à son nom et à son courriel', async () => {
    expect(await prisma.user.findUnique({ where: { id: comptes.abonne.id } })).toBeNull();
    const fiches = await ficheDe('abonne');
    expect(fiches).toHaveLength(1);
    expect(fiches[0]).toMatchObject({ firstName: 'Archive', lastName: 'abonne', deletedAt: comptes.abonne.deletedAt });
  });

  it('garde les CGU acceptées, l\'abonnement et ses règlements', async () => {
    const [{ content }] = await ficheDe('abonne');
    expect(content.cguAcceptances.map(({ version }) => version)).toEqual(['1.0', '1.1']);
    expect(content.subscriptions).toHaveLength(1);
    expect(content.subscriptions[0]).toMatchObject({ subscriptionNumber: `${MARQUE}-abo`, type: 'ANNUAL', price: 600, paidAmount: 300 });
    expect(content.subscriptions[0].payments.map(({ checkNumber }) => checkNumber)).toEqual(['CHQ-0001', 'CHQ-0002']);
  });

  it('ne garde ni le téléphone, ni l\'adresse, ni le mot de passe', async () => {
    const texte = JSON.stringify(await ficheDe('abonne'));
    expect(texte).not.toContain(TELEPHONE);
    expect(texte).not.toContain(ADRESSE);
    expect(texte).not.toContain('sans-objet');
  });

  it('compte les cinq ans depuis la fin de l\'abonnement, postérieure à la suppression', async () => {
    const [{ eraseAfter }] = await ficheDe('abonne');
    const abonnement = (await ficheDe('abonne'))[0].content.subscriptions[0];
    expect(eraseAfter).toEqual(dansCinqAns(abonnement.endDate));
  });
});

describe('Un compte purgé qui a eu une commande acceptée laisse une fiche', () => {
  it('garde la commande acceptée, ses lignes et son règlement, pas la commande refusée', async () => {
    const [{ content }] = await ficheDe('commande');
    expect(content.subscriptions).toEqual([]);
    expect(content.extraContractOrders).toHaveLength(1);
    const [commande] = content.extraContractOrders;
    expect(commande).toMatchObject({ contract: expect.any(String), season: `Épicerie ${MARQUE}`, farm: `Ferme ${MARQUE}`, totalCents: 1350 });
    expect(commande.lines.map(({ product, quantity }) => [product, quantity])).toEqual([['Lentilles', 2], ['Lentilles', 1]]);
    expect(commande.payments).toHaveLength(1);
    expect(commande.payments[0]).toMatchObject({ amountCents: 1350, checkNumber: 'CHQ-0003', dueDate: saison.dates[0].date.toISOString() });
  });

  it('compte les cinq ans depuis la suppression, postérieure à la dernière livraison', async () => {
    const [{ eraseAfter }] = await ficheDe('commande');
    expect(eraseAfter).toEqual(dansCinqAns(comptes.commande.deletedAt));
  });
});

describe('Les autres comptes ne laissent pas de fiche', () => {
  it('purge sans fiche le compte dont la seule commande a été refusée', async () => {
    expect(await prisma.user.findUnique({ where: { id: comptes.sansContrat.id } })).toBeNull();
    expect(await ficheDe('sans-contrat')).toHaveLength(0);
  });

  it('n\'archive pas un compte supprimé depuis moins de 90 jours, toujours en base', async () => {
    expect(await prisma.user.findUnique({ where: { id: comptes.recent.id } })).not.toBeNull();
    expect(await ficheDe('recent')).toHaveLength(0);
  });
});

describe('Une fiche a un terme', () => {
  it('efface la fiche échue et garde celle qui ne l\'est pas', async () => {
    expect(await prisma.accountArchive.findUnique({ where: { id: echue.id } })).toBeNull();
    expect(await prisma.accountArchive.findUnique({ where: { id: enCours.id } })).not.toBeNull();
  });
});
