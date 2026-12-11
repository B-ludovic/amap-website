/* Le contrat imprimé lit la ferme en base : exploitant·e, SIRET et mention bio
   passent de la fiche au texte par la sélection du PDF. Rendu HTML seul. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { loadContractOrder, renderExtraContractHtml } from '../../src/services/extraContractPdf.service.js';
import { contratDe } from '../helpers/contrats.js';

const MARQUE = `contrat-pdf-ferme-${randomUUID()}`;
const NOM = `Ferme ${MARQUE.slice(-6)}`;

let ferme;
let adherent;
let commande;

const texte = async () => renderExtraContractHtml(await loadContractOrder({ id: commande.id }))
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ');

beforeAll(async () => {
  ferme = await prisma.producer.create({
    data: {
      name: NOM,
      email: `${MARQUE}-ferme@example.invalid`,
      representative: 'Camille Exemple',
      siret: '12345678900012',
      certification: 'CONVERSION',
    },
  });
  adherent = await prisma.user.create({
    data: { email: `${MARQUE}@example.invalid`, password: 'inutilise', firstName: 'Lou', lastName: 'Fiche', phone: '06 00 00 00 00' },
  });
  const saison = await prisma.extraContractSeason.create({
    data: {
      kind: 'GROCERY',
      contractId: await contratDe('GROCERY'),
      label: `Saison ${MARQUE}`,
      producerId: ferme.id,
      chequePayee: NOM,
      status: 'CLOSED',
      dates: { create: [{ date: new Date('2027-06-01T22:00:00Z') }] },
      products: { create: [{ family: 'Farines', label: 'Farine de test', unitPriceCents: 250 }] },
    },
    include: { dates: true, products: true },
  });
  commande = await prisma.extraContractOrder.create({
    data: {
      userId: adherent.id,
      seasonId: saison.id,
      status: 'ACCEPTED',
      number: `TST-${MARQUE.slice(-8)}`,
      processedAt: new Date('2027-05-12T10:00:00Z'),
      paymentCount: 1,
      totalCents: 250,
      lines: { create: [{ productId: saison.products[0].id, dateId: saison.dates[0].id, quantity: 1, unitPriceCents: 250 }] },
    },
  });
});

afterAll(async () => {
  if (commande) {
    await prisma.extraContractOrderLine.deleteMany({ where: { orderId: commande.id } });
    await prisma.extraContractOrder.delete({ where: { id: commande.id } });
  }
  if (ferme) {
    await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
    await prisma.producer.delete({ where: { id: ferme.id } });
  }
  if (adherent) await prisma.user.delete({ where: { id: adherent.id } });
  await prisma.$disconnect();
});

describe('Contrat imprimé, ferme lue en base', () => {
  it('imprime l\'exploitant·e, le SIRET groupé et la mention de la fiche', async () => {
    const imprime = await texte();

    expect(imprime).toContain(`PRODUCTEUR ${NOM} Représenté par Camille Exemple`);
    expect(imprime).toContain(`${NOM} / Camille Exemple`);
    expect(imprime).toContain('Siret 123 456 789 000 12');
    expect(imprime).toContain('Livrer aux dates définies des produits en conversion bio, de qualité, frais');
  });

  it('suit la fiche quand elle change, sans rien garder de l\'ancienne', async () => {
    await prisma.producer.update({ where: { id: ferme.id }, data: { representative: null, siret: null, certification: 'NONE' } });
    const imprime = await texte();

    expect(imprime).toContain('Livrer aux dates définies des produits de qualité, frais');
    expect(imprime).not.toMatch(/Représenté par|Siret|Camille Exemple|bio/i);
  });
});
