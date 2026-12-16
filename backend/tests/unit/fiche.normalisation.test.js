/* La fiche saisie par l'admin passe par les mêmes normaliseurs que la
   candidature acceptée : une ferme s'écrit pareil d'où qu'elle vienne.
   L'exploitant·e garde sa casse, seuls ses espaces sont resserrés. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { ProducerSchema, UpdateProducerSchema } from '../../src/utils/validation.schemas.js';

const { base } = vi.hoisted(() => ({ base: { fiches: [], creees: [], modifiees: [] } }));

vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));

vi.mock('../../src/config/database.js', () => {
  const prisma = {
    $transaction: async (travail) => travail(prisma),
    $queryRaw: async () => [],
    producer: {
      // Comparaison exacte, comme l'index unique de PostgreSQL : sensible à la casse.
      findUnique: async ({ where }) =>
        base.fiches.find((f) => (where.id ? f.id === where.id : f.email === where.email)) ?? null,
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        base.creees.push(data);
        return { id: 'ferme-creee-0001', ...data };
      },
      update: async ({ where, data }) => {
        base.modifiees.push(data);
        return { id: where.id, ...data };
      },
    },
    user: { count: async () => 0 },
  };

  return { prisma };
});

const { createProducer, updateProducer } = await import('../../src/controllers/admin.controller.js');

const admin = { id: 'admin-0001', email: 'claire@example.org', role: 'ADMIN' };

// Ce que l'admin a pu taper, espaces et majuscules compris.
const saisie = {
  name: '  ferme des pois ',
  description: '  Maraîchage diversifié.  ',
  email: ' Ferme@Exemple.FR ',
  specialty: '  Légumes de saison ',
  city: '  clamart ',
  postalCode: ' 92140 ',
  address: ' 4 rue des prés ',
  representative: '  Simon   et Claire  RONCERAY ',
  farmDetailLabel: ' Surface ',
  farmDetail: ' 4 hectares ',
};

const normalisee = {
  name: 'Ferme Des Pois',
  description: 'Maraîchage diversifié.',
  email: 'ferme@exemple.fr',
  specialty: 'Légumes de saison',
  city: 'Clamart',
  postalCode: '92140',
  address: '4 Rue Des Prés',
  representative: 'Simon et Claire RONCERAY',
  farmDetailLabel: 'Surface',
  farmDetail: '4 hectares',
};

beforeEach(() => {
  base.fiches = [];
  base.creees.length = 0;
  base.modifiees.length = 0;
});

describe('Le schéma de la fiche', () => {
  it('normalise chaque champ texte à la création', () => {
    expect(ProducerSchema.safeParse(saisie).data).toMatchObject(normalisee);
  });

  it('normalise de même un champ modifié seul, sans inventer les autres', () => {
    expect(UpdateProducerSchema.safeParse({ city: ' saint-denis ', email: 'A@B.FR' }).data)
      .toEqual({ city: 'Saint-denis', email: 'a@b.fr' });
  });

  it.each([
    ['name', '   ', 'Nom requis'],
    ['description', '   ', 'Description requise'],
    ['address', 'x'.repeat(201), 'Adresse : 200 caractères maximum'],
    ['representative', 'x'.repeat(121), 'Exploitant·e : 120 caractères maximum'],
  ])('%s vide ou trop long : refusé avec son message', (champ, valeur, attendu) => {
    expect(ProducerSchema.safeParse({ ...saisie, [champ]: valeur }).error.issues[0].message).toBe(attendu);
  });
});

describe('La création et la modification d’une fiche par l’admin', () => {
  it('écrivent la fiche normalisée', async () => {
    const { statut } = await appeler(createProducer, { body: saisie, user: admin });

    expect(statut).toBe(201);
    expect(base.creees[0]).toMatchObject(normalisee);
  });

  it('reconnaissent un email déjà pris malgré la casse de la saisie', async () => {
    base.fiches = [{ id: 'ferme-0001', email: 'ferme@exemple.fr' }];

    const { statut } = await appeler(createProducer, { body: saisie, user: admin });

    expect(statut).toBe(409);
    expect(base.creees).toHaveLength(0);
  });

  it('normalisent une modification', async () => {
    base.fiches = [{ id: 'ferme-0001', name: 'Ferme Des Pois', email: 'ferme@exemple.fr', isActive: true }];

    await appeler(updateProducer, { params: { id: 'ferme-0001' }, body: saisie, user: admin });

    expect(base.modifiees[0]).toMatchObject(normalisee);
  });
});
