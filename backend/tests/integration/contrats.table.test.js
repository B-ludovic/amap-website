/* La table des contrats porte, par sa migration, les deux contrats d'avant
   elle : libellé, préfixe de numéro, adresse, et le type de produits que le
   contrat imprimé écrit après « des ». */

import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../src/config/database.js';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Table des contrats', () => {
  it('porte l\'épicerie et les œufs, chacun avec son libellé, son préfixe et son adresse', async () => {
    const contrats = await prisma.extraContract.findMany({
      where: { legacyKind: { not: null } },
      select: { legacyKind: true, label: true, numberPrefix: true, slug: true },
      orderBy: { legacyKind: 'asc' },
    });

    expect(contrats).toEqual([
      { legacyKind: 'EGGS', label: 'Contrat œufs', numberPrefix: 'OEU', slug: 'oeufs' },
      { legacyKind: 'GROCERY', label: 'Contrat épicerie', numberPrefix: 'EPI', slug: 'epicerie' },
    ]);
  });

  it('écrit le type de produits au pluriel, comme le texte de la cliente', async () => {
    const epicerie = await prisma.extraContract.findUnique({ where: { legacyKind: 'GROCERY' }, select: { productLabel: true } });
    const oeufs = await prisma.extraContract.findUnique({ where: { legacyKind: 'EGGS' }, select: { productLabel: true } });

    expect(epicerie.productLabel).toBe('produits d\'épicerie');
    expect(oeufs.productLabel).toBe('œufs');
  });
});
