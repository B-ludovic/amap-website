import { prisma } from '../../src/config/database.js';

// Le contrat créé par la migration pour une sorte : les lignes de test le portent comme les vraies.
const ids = new Map();

export async function contratDe(kind) {
  if (!ids.has(kind)) {
    const { id } = await prisma.extraContract.findUniqueOrThrow({ where: { legacyKind: kind }, select: { id: true } });
    ids.set(kind, id);
  }
  return ids.get(kind);
}
