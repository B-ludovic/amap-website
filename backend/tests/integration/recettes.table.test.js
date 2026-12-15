/* La table des recettes porte, par sa migration, les recettes de
   src/data/recettes.json, publiées et sous leur numéro. */

import { readFileSync } from 'node:fs';
import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../src/config/database.js';

const fichier = JSON.parse(readFileSync(new URL('../../src/data/recettes.json', import.meta.url), 'utf8'));
const importees = { id: { lte: fichier.length } };

class Annulation extends Error {}

const essai = {
  title: 'Recette d\'essai',
  readyInMinutes: 10,
  servings: 2,
  category: 'Side',
  steps: [],
  extendedIngredients: [],
};

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Table des recettes', () => {
  it('porte chaque recette du fichier à l\'identique, sous le même numéro', async () => {
    const lignes = await prisma.recipe.findMany({
      where: importees,
      orderBy: { id: 'asc' },
      omit: { isPublished: true, createdAt: true, updatedAt: true },
    });

    expect(lignes.map(({ id, ...reste }) => ({ id: String(id), ...reste }))).toEqual(fichier);
  });

  it('publie les recettes importées', async () => {
    expect(await prisma.recipe.count({ where: { ...importees, isPublished: false } })).toBe(0);
  });

  it('donne à une recette créée ensuite un numéro libre, après les importées', async () => {
    await expect(prisma.$transaction(async (tx) => {
      const creee = await tx.recipe.create({ data: essai });
      expect(creee.id).toBeGreaterThan(fichier.length);
      expect(creee.isPublished).toBe(false);
      throw new Annulation();
    })).rejects.toBeInstanceOf(Annulation);
  });

  it('refuse un second titre identique', async () => {
    await expect(prisma.$transaction(async (tx) => {
      await tx.recipe.create({ data: { ...essai, title: fichier[0].title } });
      throw new Annulation();
    })).rejects.toMatchObject({ code: 'P2002' });
  });
});
