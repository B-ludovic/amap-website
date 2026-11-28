/* Une fiche à laquelle un compte producteur est rattaché ne se désactive ni ne
   se supprime : l'admin retire d'abord l'accès, explicitement. Le refus est
   consigné. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base, verrous, journal } = vi.hoisted(() => ({
  base: { fiches: [], comptes: [], ecritures: 0, suppressions: 0 },
  verrous: [],
  journal: [],
}));

vi.mock('../../src/services/audit.service.js', () => ({
  logAudit: async (_req, action, severite, cible, details, code) => { journal.push({ action, severite, cible, details, code }); },
}));
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));

const ficheDe = (id) => base.fiches.find((f) => f.id === id);

vi.mock('../../src/config/database.js', () => {
  const prisma = {
    $transaction: async (travail) => travail(prisma),
    $queryRaw: async (morceaux, ...valeurs) => {
      verrous.push({ table: morceaux.join('?').match(/FROM "(\w+)"/)[1], id: valeurs[0] });
      return [];
    },
    producer: {
      findUnique: async ({ where, include }) => {
        const fiche = (where.id ? ficheDe(where.id) : base.fiches.find((f) => f.email === where.email)) ?? null;
        if (!fiche || !include) return fiche;
        return { ...fiche, products: [], _count: { accounts: base.comptes.filter((c) => c.producerId === fiche.id).length } };
      },
      delete: async () => { base.suppressions += 1; },
      update: async ({ where, data }) => {
        base.ecritures += 1;
        return { ...Object.assign(ficheDe(where.id), data) };
      },
    },
    user: {
      count: async ({ where }) => base.comptes.filter((c) => c.producerId === where.producerId).length,
    },
  };

  return { prisma };
});

const { updateProducer, deleteProducer } = await import('../../src/controllers/admin.controller.js');

const admin = { id: 'admin-0001', email: 'claire@example.org', role: 'ADMIN' };
const modifier = (body) => appeler(updateProducer, { params: { id: 'ferme-0001' }, body, user: admin });
const supprimer = () => appeler(deleteProducer, { params: { id: 'ferme-0001' }, user: admin });

const refus = (geste) => ({
  action: 'FAILED_PRODUCER_ADMIN_WRITE',
  severite: 'IMPORTANT',
  cible: { type: 'PRODUCER', id: 'ferme-0001', label: 'La Ferme des Lilas' },
  details: { motif: 'FICHE_RATTACHEE', geste },
  code: 'FICHE_RATTACHEE',
});

beforeEach(() => {
  base.fiches = [{ id: 'ferme-0001', name: 'La Ferme des Lilas', email: 'lilas@example.org', isActive: true }];
  base.comptes = [{ id: 'user-0001', producerId: 'ferme-0001' }];
  base.ecritures = 0;
  base.suppressions = 0;
  verrous.length = 0;
  journal.length = 0;
});

describe('Désactivation d\'une fiche producteur', () => {
  it('refuse tant qu\'un compte y est rattaché, sous le verrou de la fiche, et le consigne', async () => {
    const { statut } = await modifier({ isActive: false });

    expect(statut).toBe(409);
    expect(ficheDe('ferme-0001').isActive).toBe(true);
    expect(base.ecritures).toBe(0);
    expect(verrous).toEqual([{ table: 'Producer', id: 'ferme-0001' }]);
    expect(journal).toEqual([refus('UPDATE_PRODUCER')]);
  });

  it('désactive une fiche sans compte rattaché', async () => {
    base.comptes = [];
    const { statut } = await modifier({ isActive: false });

    expect(statut).toBe(200);
    expect(ficheDe('ferme-0001').isActive).toBe(false);
  });

  it('laisse modifier une fiche rattachée qui reste active', async () => {
    const { statut } = await modifier({ isActive: true, description: 'Maraîchage' });

    expect(statut).toBe(200);
    expect(ficheDe('ferme-0001').description).toBe('Maraîchage');
  });
});

describe('Suppression d\'une fiche producteur', () => {
  it('refuse tant qu\'un compte y est rattaché, et le consigne', async () => {
    const { statut } = await supprimer();

    expect(statut).toBe(409);
    expect(base.suppressions).toBe(0);
    expect(journal).toEqual([refus('DELETE_PRODUCER')]);
  });

  it('supprime une fiche sans compte ni produit', async () => {
    base.comptes = [];
    const { statut } = await supprimer();

    expect(statut).toBe(200);
    expect(base.suppressions).toBe(1);
    expect(journal.map((ligne) => ligne.action)).toEqual(['DELETE_PRODUCER']);
  });
});
