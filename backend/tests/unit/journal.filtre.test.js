/* Le filtre par action du journal d'audit suit l'énumération de la base : une
   action ajoutée par migration se filtre sans retoucher une liste à la main. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { requetes } = vi.hoisted(() => ({ requetes: [] }));

vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/config/database.js', () => ({
  prisma: {
    auditLog: {
      findMany: async ({ where }) => { requetes.push(where); return []; },
      count: async () => 0,
    },
  },
}));

const { getAuditLogs } = await import('../../src/controllers/admin.controller.js');

const lire = (query) => appeler(getAuditLogs, { query, user: { id: 'admin-0001', role: 'ADMIN' } });

beforeEach(() => {
  requetes.length = 0;
});

describe('Filtre du journal d\'audit par action', () => {
  it.each([
    'FAILED_PRODUCER_SPACE_WRITE',
    'FAILED_PRODUCER_ADMIN_WRITE',
    'FAILED_PRODUCER_SCOPE_CHECK',
    'REQUEST_PRODUCT_DELETION',
    'FAILED_ACCOUNT_REAUTH',
    'DELETE_USER',
  ])('accepte %s', async (action) => {
    const { statut } = await lire({ action });

    expect(statut).toBe(200);
    expect(requetes).toEqual([{ action }]);
  });

  it.each(['ACTION_INCONNUE', 'constructor', '__proto__', 'delete_user'])('refuse %s', async (action) => {
    const { statut, message } = await lire({ action });

    expect(statut).toBe(400);
    expect(message).toBe('Action invalide');
    expect(requetes).toHaveLength(0);
  });
});
