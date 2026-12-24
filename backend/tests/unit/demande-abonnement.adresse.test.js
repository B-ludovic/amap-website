/* L'adresse postale n'est plus demandée à l'inscription : elle arrive avec la
   demande d'abonnement, qui l'écrit sur le compte pour le contrat. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { RegisterSchema } from '../../src/utils/validation.schemas.js';
import { CGU_VERSION } from '../../src/config/cgu.js';

const { base } = vi.hoisted(() => ({ base: { comptes: [], demandes: [], enCours: null } }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    user: {
      findUnique: async () => ({
        id: 'adherente-0001',
        firstName: 'Camille',
        lastName: 'RENARD',
        email: 'camille@example.org',
        phone: '06 12 34 56 78',
        address: null,
      }),
      update: async ({ data }) => {
        base.comptes.push(data);
        return data;
      },
    },
    amapClosure: { findMany: async () => [] },
    pricingGrid: {
      findMany: async () => [{ id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') }],
    },
    subscriptionRequest: {
      findFirst: async () => base.enCours,
      create: async ({ data }) => {
        base.demandes.push(data);
        return { id: 'demande-0001', ...data };
      },
    },
    $transaction: (operations) => Promise.all(operations),
  },
}));
vi.mock('../../src/services/email.service.js', () => ({
  default: {
    sendSubscriptionRequestConfirmation: async () => ({ success: true }),
    sendSubscriptionRequestNotice: async () => ({ success: true }),
  },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

const { submitRequest } = await import('../../src/controllers/subscription-requests.controller.js');

const demande = {
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
  paymentType: '1',
  paymentMethod: 'CHEQUE',
  street: '12 rue des fleurs',
  postalCode: '92140',
  city: 'clamart',
};

const deposer = (corps) => appeler(submitRequest, { body: corps, user: { id: 'adherente-0001' } });

beforeEach(() => {
  base.comptes = [];
  base.demandes = [];
  base.enCours = null;
});

describe('La demande d’abonnement porte l’adresse postale', () => {
  it('l’écrit sur le compte, sous la forme que le contrat sait lire', async () => {
    const { statut } = await deposer(demande);

    expect(statut).toBe(201);
    expect(base.comptes).toEqual([{ address: '12 Rue Des Fleurs, 92140 Clamart' }]);
    expect(base.demandes).toHaveLength(1);
  });

  it.each([
    [{ street: '  ' }, 'Adresse requise'],
    [{ postalCode: '9214' }, 'Code postal invalide (5 chiffres)'],
    [{ city: undefined }, 'Ville requise'],
  ])('refuse une adresse incomplète (%o)', async (manque, message) => {
    const { statut, message: recu } = await deposer({ ...demande, ...manque });

    expect(statut).toBe(400);
    expect(recu).toBe(message);
    expect(base.comptes).toEqual([]);
    expect(base.demandes).toEqual([]);
  });

  it('ne touche pas au compte quand une demande est déjà en cours', async () => {
    base.enCours = { id: 'demande-0000', status: 'PENDING' };
    const { statut } = await deposer(demande);

    expect(statut).toBe(409);
    expect(base.comptes).toEqual([]);
  });
});

describe('L’inscription ne la demande plus', () => {
  it('crée un compte sans adresse, et ignore celle qu’on enverrait quand même', () => {
    const { success, data } = RegisterSchema.safeParse({
      email: 'camille@example.org',
      firstName: 'Camille',
      lastName: 'Renard',
      phone: '0612345678',
      address: '12 rue des Fleurs, 92140 Clamart',
      cguVersion: CGU_VERSION,
    });

    expect(success).toBe(true);
    expect(data).not.toHaveProperty('address');
  });
});
