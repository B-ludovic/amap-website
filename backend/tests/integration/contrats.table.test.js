/* La table des contrats reprend, par sa migration, les deux contrats de la
   config : même libellé, même préfixe de numéro, adresse égale au nom de
   fichier, et le type de produits que le contrat imprimé écrit après « des ». */

import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../src/config/database.js';
import { EXTRA_CONTRACTS } from '../../src/config/extraContracts.js';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Table des contrats', () => {
  it('porte un contrat par sorte de la config, aux mêmes libellé, préfixe et nom de fichier', async () => {
    const contrats = await prisma.extraContract.findMany({
      where: { legacyKind: { not: null } },
      select: { legacyKind: true, label: true, numberPrefix: true, slug: true },
      orderBy: { legacyKind: 'asc' },
    });

    expect(contrats).toEqual(Object.entries(EXTRA_CONTRACTS).map(([kind, { label, numberPrefix, fileName }]) => ({
      legacyKind: kind, label, numberPrefix, slug: fileName,
    })));
  });

  it('écrit le type de produits au pluriel, comme le texte de la cliente', async () => {
    const epicerie = await prisma.extraContract.findUnique({ where: { legacyKind: 'GROCERY' }, select: { productLabel: true } });
    const oeufs = await prisma.extraContract.findUnique({ where: { legacyKind: 'EGGS' }, select: { productLabel: true } });

    expect(epicerie.productLabel).toBe('produits d\'épicerie');
    expect(oeufs.productLabel).toBe('œufs');
  });
});
