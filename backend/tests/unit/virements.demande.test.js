/* La demande d'abonnement porte le moyen choisi par l'adhérent ; un contrat
   se règle selon son échéancier enregistré, à défaut selon sa demande. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { demandes: [] } }));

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
      update: async ({ data }) => data,
    },
    amapClosure: { findMany: async () => [] },
    pricingGrid: {
      findMany: async () => [{ id: 'grille-origine', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8, effectiveFrom: new Date('2000-01-01T00:00:00Z') }],
    },
    subscriptionRequest: {
      findFirst: async () => null,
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
const { modaliteDuContrat } = await import('../../src/utils/subscriptionPricing.js');

const demande = {
  type: 'ANNUAL',
  basketSize: 'SMALL',
  paymentType: '4',
  paymentMethod: 'TRANSFER',
  street: '12 rue des fleurs',
  postalCode: '92140',
  city: 'clamart',
};

const deposer = (corps) => appeler(submitRequest, { body: corps, user: { id: 'adherente-0001' } });

beforeEach(() => {
  base.demandes = [];
});

describe('Le moyen de règlement de la demande', () => {
  it('enregistre le virement choisi avec le nombre', async () => {
    const { statut } = await deposer(demande);

    expect(statut).toBe(201);
    expect(base.demandes[0]).toMatchObject({ paymentType: '4', paymentMethod: 'TRANSFER' });
  });

  it.each([
    ['sans moyen', undefined],
    ['en espèces', 'CASH'],
  ])('refuse une demande %s, sans rien écrire', async (_cas, paymentMethod) => {
    const { statut, message } = await deposer({ ...demande, paymentMethod });

    expect(statut).toBe(400);
    expect(message).toBe('Moyen de règlement invalide');
    expect(base.demandes).toEqual([]);
  });
});

describe('La modalité d\'un contrat', () => {
  const demandee = { paymentType: '4', paymentMethod: 'TRANSFER' };

  it('suit l\'échéancier enregistré, que l\'équipe a pu changer', () => {
    const cheques = [{ method: 'CHEQUE' }, { method: 'CHEQUE' }];

    expect(modaliteDuContrat(cheques, demandee)).toEqual({ method: 'CHEQUE', paymentType: '2' });
  });

  it('reprend la demande tant que rien n\'est enregistré', () => {
    expect(modaliteDuContrat([], demandee)).toEqual({ method: 'TRANSFER', paymentType: '4' });
  });

  it('ne suppose rien pour un contrat sans demande ni règlement', () => {
    expect(modaliteDuContrat([], null)).toBeNull();
  });
});
