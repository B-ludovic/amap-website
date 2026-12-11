/* Le job de rétention, contre la base de test, face aux intérêts pour les
   contrats œufs et épicerie : un compte supprimé depuis plus de 90 jours part
   avec ses intérêts ; un compte non vérifié qui en porte un est gardé. */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/database.js';
import { runRetentionJob } from '../../src/jobs/dataRetention.job.js';
import { contratDe } from '../helpers/contrats.js';

const MARQUE = `retention-interet-${randomUUID()}`;
const JOUR = 24 * 60 * 60 * 1000;

let debut;
let supprime;
let nonVerifie;

const compte = (nom, champs) => prisma.user.create({
  data: {
    email: `${MARQUE}-${nom}@example.invalid`,
    password: 'sans-objet',
    firstName: 'Rétention',
    lastName: nom,
    role: 'MEMBER',
    ...champs,
  },
});

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  debut = new Date();

  supprime = await compte('supprime', {
    emailVerified: true,
    deletedAt: new Date(Date.now() - 91 * JOUR),
    extraContractRequests: { create: [{ contractId: await contratDe('oeufs') }, { contractId: await contratDe('epicerie') }] },
  });
  nonVerifie = await compte('non-verifie', {
    emailVerified: false,
    createdAt: new Date(Date.now() - 31 * JOUR),
    extraContractRequests: { create: { contractId: await contratDe('oeufs') } },
  });

  await runRetentionJob();
});

afterAll(async () => {
  const ids = [supprime?.id, nonVerifie?.id].filter(Boolean);
  await prisma.extraContractRequest.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  if (debut) {
    await prisma.auditLog.deleteMany({
      where: { adminId: null, action: { in: ['PURGE_USER_DATA', 'RETENTION_JOB_RUN'] }, createdAt: { gte: debut } },
    });
  }
  await prisma.$disconnect();
});

describe('Purge RGPD et intérêts pour les contrats œufs et épicerie', () => {
  it('purge le compte supprimé depuis plus de 90 jours avec ses deux intérêts', async () => {
    expect(await prisma.user.findUnique({ where: { id: supprime.id } })).toBeNull();
    expect(await prisma.extraContractRequest.count({ where: { userId: supprime.id } })).toBe(0);
  });

  it('garde le compte non vérifié qui porte un intérêt, et son intérêt', async () => {
    expect(await prisma.user.findUnique({ where: { id: nonVerifie.id } })).not.toBeNull();
    expect(await prisma.extraContractRequest.count({ where: { userId: nonVerifie.id } })).toBe(1);
  });
});
