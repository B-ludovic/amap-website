/* La migration 20261201120000_phone_pairs range l'existant avec une copie SQL
   de normalizePhone. Les deux règles doivent rendre le même numéro, sinon une
   ligne ancienne et une ligne neuve s'affichent différemment. */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import { prisma } from '../../src/config/database.js';
import { normalizePhone } from '../../src/utils/normalize.js';
import { saisiesTelephone } from '../fixtures/telephones.js';

const MIGRATION = new URL('../../prisma/migrations/20261201120000_phone_pairs/migration.sql', import.meta.url);

beforeAll(async () => {
  const sql = await readFile(MIGRATION, 'utf8');
  const fonction = sql.match(/CREATE FUNCTION[\s\S]+?\$\$;/)[0];
  await prisma.$executeRawUnsafe(fonction.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'));
});

afterAll(async () => {
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS "normalize_phone_pairs"(text)');
  await prisma.$disconnect();
});

describe('La migration et le code rangent un numéro de la même façon', () => {
  it.each(saisiesTelephone)('« %s »', async (saisie, attendu) => {
    const [{ range }] = await prisma.$queryRawUnsafe('SELECT "normalize_phone_pairs"($1) AS range', saisie);
    expect(range).toBe(attendu);
    expect(range).toBe(normalizePhone(saisie));
  });

  it('laisse une absence de numéro telle quelle', async () => {
    const [{ range }] = await prisma.$queryRawUnsafe('SELECT "normalize_phone_pairs"(NULL::text) AS range');
    expect(range).toBeNull();
  });
});
