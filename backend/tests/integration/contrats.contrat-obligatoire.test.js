/* Chaque saison et chaque intérêt tient à un contrat : la base elle-même refuse
   une ligne sans contrat, quel que soit le code qui l'écrit. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';

const MARQUE = `contrat-obligatoire-${randomUUID()}`;

let ferme;
let adherent;

beforeAll(async () => {
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}-ferme@example.invalid` } });
  adherent = await prisma.user.create({
    data: { email: `${MARQUE}@example.invalid`, password: 'x', firstName: 'Contrat', lastName: 'Obligatoire' },
  });
});

afterAll(async () => {
  await prisma.extraContractRequest.deleteMany({ where: { userId: adherent.id } });
  await prisma.extraContractSeason.deleteMany({ where: { producerId: ferme.id } });
  await prisma.user.delete({ where: { id: adherent.id } });
  await prisma.producer.delete({ where: { id: ferme.id } });
  await prisma.$disconnect();
});

describe('Contrat obligatoire', () => {
  it('pour une saison', async () => {
    await expect(prisma.$executeRaw`
      INSERT INTO "ExtraContractSeason" (id, label, "producerId", "chequePayee", "updatedAt")
      VALUES (${randomUUID()}, ${`Saison ${MARQUE}`}, ${ferme.id}, 'Ferme du test', now())
    `).rejects.toThrow(/contractId/);
    expect(await prisma.extraContractSeason.count({ where: { producerId: ferme.id } })).toBe(0);
  });

  it('pour un intérêt', async () => {
    await expect(prisma.$executeRaw`
      INSERT INTO "ExtraContractRequest" (id, "userId", "updatedAt")
      VALUES (${randomUUID()}, ${adherent.id}, now())
    `).rejects.toThrow(/contractId/);
    expect(await prisma.extraContractRequest.count({ where: { userId: adherent.id } })).toBe(0);
  });
});
