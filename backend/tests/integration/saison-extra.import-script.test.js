/* Le script qui charge une saison depuis un fichier local, lancé pour de vrai
   contre la base de test : la saison naît en brouillon, rattachée à son contrat
   et à la ferme de celui-ci. Le catalogue est fictif. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { prisma } from '../../src/config/database.js';

const MARQUE = `import-saison-${randomUUID()}`;
const COURT = MARQUE.slice(-8).toUpperCase();
const SCRIPT = fileURLToPath(new URL('../../prisma/import-extra-contract-season.js', import.meta.url));
const BACKEND = fileURLToPath(new URL('../..', import.meta.url));

let dossier;
let ferme;
let contrat;

beforeAll(async () => {
  dossier = await mkdtemp(join(tmpdir(), 'import-saison-'));
  ferme = await prisma.producer.create({ data: { name: `Ferme ${MARQUE}`, email: `${MARQUE}@example.invalid` } });
  contrat = await prisma.extraContract.create({
    data: {
      label: `Contrat ${MARQUE}`,
      productLabel: 'produits de test',
      slug: `import-${COURT.toLowerCase()}`,
      numberPrefix: `I${COURT}`,
      producerId: ferme.id,
    },
  });
});

afterAll(async () => {
  await prisma.extraContractSeason.deleteMany({ where: { contractId: contrat.id } });
  await prisma.extraContract.delete({ where: { id: contrat.id } });
  await prisma.producer.delete({ where: { id: ferme.id } });
  await rm(dossier, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('Script d\'import d\'une saison', () => {
  it('crée la saison en brouillon, avec le contrat et sa ferme, ses dates et ses produits', async () => {
    const fichier = join(dossier, 'saison.json');
    await writeFile(fichier, JSON.stringify({
      dates: ['2030-06-05', '2030-09-04'],
      payment: { chequePayee: 'Ferme fictive', chequeCounts: [1, 2] },
      families: [{ name: 'Farines', products: [
        { label: 'Farine A', description: '1 kg', unitPriceCents: 350 },
        { label: 'Farine B', description: null, unitPriceCents: 1200 },
      ] }],
    }));

    await promisify(execFile)(process.execPath, [SCRIPT, fichier, '--contrat', contrat.slug, '--libelle', `Saison ${MARQUE}`], {
      cwd: BACKEND,
      env: { ...process.env },
    });

    const saison = await prisma.extraContractSeason.findFirst({
      where: { contractId: contrat.id },
      select: { label: true, status: true, producerId: true, maxPaymentCount: true, chequePayee: true, _count: { select: { dates: true, products: true } } },
    });
    expect(saison).toEqual({
      label: `Saison ${MARQUE}`,
      status: 'DRAFT',
      producerId: ferme.id,
      maxPaymentCount: 2,
      chequePayee: 'Ferme fictive',
      _count: { dates: 2, products: 2 },
    });
  });
});
