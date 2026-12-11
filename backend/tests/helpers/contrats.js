import { prisma } from '../../src/config/database.js';

// Les contrats créés par la migration (epicerie, oeufs), retrouvés par leur adresse.
const ids = new Map();

export async function contratDe(slug) {
  if (!ids.has(slug)) {
    const { id } = await prisma.extraContract.findUniqueOrThrow({ where: { slug }, select: { id: true } });
    ids.set(slug, id);
  }
  return ids.get(slug);
}
