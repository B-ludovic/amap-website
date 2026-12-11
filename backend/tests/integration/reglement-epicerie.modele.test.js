/* La table des règlements épicerie, contre la base de test : une commande se
   paie par chèque tant que rien n'est choisi, un règlement naît attendu, il
   tombe sur une livraison ou porte sa propre date (jamais les deux, jamais
   aucune), une livraison d'une commande ne porte qu'un règlement, et ni la
   livraison ni la commande qui portent un règlement ne se suppriment. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';

import { contratDe } from '../helpers/contrats.js';
const MARQUE = `reglement-epicerie-${randomUUID()}`;

let adherent;
let ferme;
let saison;
let commande;
let reglement;

beforeAll(async () => {
  adherent = await prisma.user.create({
    data: {
      email: `${MARQUE}@example.invalid`,
      password: 'sans-objet',
      firstName: 'Règlement',
      lastName: 'Épicerie',
      role: 'MEMBER',
      emailVerified: true,
    },
  });
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  saison = await prisma.extraContractSeason.create({
    data: {
      kind: 'GROCERY',
      contractId: await contratDe('GROCERY'),
      label: `Épicerie ${MARQUE}`,
      producerId: ferme.id,
      chequePayee: 'Ferme',
      dates: { create: [{ date: new Date('2027-06-02T16:00:00Z') }, { date: new Date('2027-09-01T16:00:00Z') }] },
    },
    include: { dates: { orderBy: { date: 'asc' } } },
  });
  commande = await prisma.extraContractOrder.create({
    data: { userId: adherent.id, seasonId: saison.id, paymentCount: 1, totalCents: 1000 },
  });
  reglement = await prisma.extraContractPayment.create({
    data: { orderId: commande.id, dateId: saison.dates[0].id, amountCents: 1000 },
  });
});

afterAll(async () => {
  if (commande) {
    await prisma.extraContractPayment.deleteMany({ where: { orderId: commande.id } });
    await prisma.extraContractOrder.deleteMany({ where: { id: commande.id } });
  }
  if (saison) await prisma.extraContractSeason.delete({ where: { id: saison.id } });
  if (ferme) await prisma.producer.delete({ where: { id: ferme.id } });
  if (adherent) await prisma.user.delete({ where: { id: adherent.id } });
  await prisma.$disconnect();
});

describe('Règlements des commandes épicerie', () => {
  it('une commande se paie par chèque tant que rien n\'est choisi, et un règlement naît attendu', () => {
    expect(commande.paymentMethod).toBe('CHEQUE');
    expect(reglement.status).toBe('EXPECTED');
  });

  it('refuse un second règlement pour la même livraison de la même commande', async () => {
    await expect(prisma.extraContractPayment.create({
      data: { orderId: commande.id, dateId: saison.dates[0].id, amountCents: 1 },
    })).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.extraContractPayment.count({ where: { orderId: commande.id } })).toBe(1);
  });

  it('accepte un 2e règlement à sa propre date, sans livraison', async () => {
    await prisma.extraContractPayment.create({
      data: { orderId: commande.id, dueDate: new Date('2027-07-15T10:00:00Z'), amountCents: 500 },
    });
    expect(await prisma.extraContractPayment.count({ where: { orderId: commande.id } })).toBe(2);
  });

  it('refuse un règlement sans livraison ni date propre, ou avec les deux', async () => {
    const contrainte = /ExtraContractPayment_dateId_or_dueDate_check/;
    await expect(prisma.extraContractPayment.create({
      data: { orderId: commande.id, amountCents: 1 },
    })).rejects.toThrow(contrainte);
    await expect(prisma.extraContractPayment.create({
      data: { orderId: commande.id, dateId: saison.dates[1].id, dueDate: new Date('2027-07-15T10:00:00Z'), amountCents: 1 },
    })).rejects.toThrow(contrainte);
    expect(await prisma.extraContractPayment.count({ where: { orderId: commande.id } })).toBe(2);
  });

  it('refuse de supprimer une livraison qui porte un règlement', async () => {
    await expect(prisma.extraContractDate.delete({ where: { id: saison.dates[0].id } }))
      .rejects.toMatchObject({ code: 'P2003' });
    expect(await prisma.extraContractPayment.count({ where: { id: reglement.id } })).toBe(1);
  });

  it('refuse de supprimer une commande qui porte un règlement', async () => {
    await expect(prisma.extraContractOrder.delete({ where: { id: commande.id } }))
      .rejects.toMatchObject({ code: 'P2003' });
  });
});
