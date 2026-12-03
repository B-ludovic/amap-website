/* Changer la taille du panier ou le tarif d'un contrat recalcule son prix sur
   la grille rattachée au contrat, jamais sur celle du jour. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';
import { HttpConflictError } from '../../src/utils/httpErrors.js';

const { base } = vi.hoisted(() => ({
  base: { contrat: null, chequesRemis: 0, ecrit: null },
}));

vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

// La grille du jour ne doit jamais être lue : toute lecture fait échouer le test.
vi.mock('../../src/services/pricingGrid.service.js', () => ({
  findGridInForce: async () => { throw new Error('Grille du jour lue'); },
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscription: {
      findUnique: async () => ({ ...base.contrat }),
      update: async ({ data }) => {
        base.ecrit = data;
        return { ...base.contrat, ...data };
      },
    },
    payment: { count: async () => base.chequesRemis },
  },
}));

const { updateSubscription } = await import('../../src/controllers/subscriptions.controller.js');

// Grille d'origine : un contrat signé dessus la garde, quel que soit le tarif du jour.
const grilleDuContrat = { id: 'grille-2000', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8 };

const contrat = (champs = {}) => ({
  id: 'contrat-0001',
  subscriptionNumber: 'SUB-2026-014',
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
  price: 931,
  paidAmount: 0,
  startDate: new Date('2026-01-07T12:00:00Z'),
  endDate: new Date('2027-01-07T12:00:00Z'),
  pricingGridId: grilleDuContrat.id,
  pricingGrid: grilleDuContrat,
  ...champs,
});

const modifier = (body) => appeler(updateSubscription, { params: { id: 'contrat-0001' }, body });

beforeEach(() => {
  base.contrat = contrat();
  base.chequesRemis = 0;
  base.ecrit = null;
});

describe('Modifier la formule d\'un contrat', () => {
  it.each([
    ['petit vers grand panier', {}, { basketSize: 'LARGE' }, 1460.2],
    ['normal vers solidaire', {}, { pricingType: 'SOLIDARITY' }, 186.2],
    ['grand panier vers petit, en solidaire', { basketSize: 'LARGE', pricingType: 'SOLIDARITY', price: 292.04 },
      { basketSize: 'SMALL' }, 186.2],
    ['découverte, petit vers grand panier', { type: 'DISCOVERY', price: 228 }, { basketSize: 'LARGE' }, 357.6],
    ['taille et tarif ensemble', {}, { basketSize: 'LARGE', pricingType: 'SOLIDARITY' }, 292.04],
  ])('%s : prix recalculé sur la grille du contrat', async (_cas, depart, body, attendu) => {
    base.contrat = contrat(depart);

    const { statut, corps } = await modifier(body);

    expect(statut).toBe(200);
    expect(base.ecrit.price).toBe(attendu);
    expect(corps.data.price).toBe(attendu);
  });

  it('garde le prix saisi par l\'admin en même temps que la taille', async () => {
    const { statut } = await modifier({ basketSize: 'LARGE', price: 1200 });

    expect(statut).toBe(200);
    expect(base.ecrit).toMatchObject({ basketSize: 'LARGE', price: 1200 });
  });

  it.each([
    ['la même taille', { basketSize: 'SMALL' }],
    ['le même tarif', { pricingType: 'NORMAL' }],
    ['la seule date de fin', { endDate: '2027-02-01' }],
  ])('ne touche pas à un prix ajusté quand on renvoie %s', async (_cas, body) => {
    base.contrat = contrat({ price: 500.5 });

    const { statut } = await modifier(body);

    expect(statut).toBe(200);
    expect(base.ecrit).not.toHaveProperty('price');
  });

  it('refuse un changement de taille une fois les chèques remis', async () => {
    base.chequesRemis = 4;

    const { erreur, statut, message } = await modifier({ basketSize: 'LARGE' });

    expect(erreur).toBeInstanceOf(HttpConflictError);
    expect(statut).toBe(409);
    expect(message).toMatch(/taille du panier ou le tarif ne peut plus changer/);
    expect(base.ecrit).toBeNull();
  });

  it('accepte un changement qui laisse le prix intact, chèques remis', async () => {
    base.contrat = contrat({ price: 1460.2 });
    base.chequesRemis = 4;

    const { statut } = await modifier({ basketSize: 'LARGE' });

    expect(statut).toBe(200);
    expect(base.ecrit).toMatchObject({ basketSize: 'LARGE', price: 1460.2 });
  });
});
