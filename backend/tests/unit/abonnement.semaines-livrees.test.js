/* Le nombre de paniers payés appartient au contrat : le prix, la ligne créée et
   le décompte des retraits le lisent tous, formule pleine par défaut. */

import { describe, it, expect, vi } from 'vitest';

const GRILLE = { id: 'grille-1', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8 };

vi.mock('../../src/services/pricingGrid.service.js', () => ({ findGridInForce: async () => GRILLE }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    $transaction: async (travail) => travail({
      subscription: {
        findMany: async () => [],
        create: async ({ data }) => ({ id: 'contrat-1', ...data }),
      },
    }),
  },
}));

const { computeSubscriptionPrice } = await import('../../src/utils/subscriptionPricing.js');
const { createSubscriptionWithNumber } = await import('../../src/services/subscriptionNumber.service.js');
const { computeRemainingPickups } = await import('../../src/utils/subscriptionSchedule.js');

describe('Prix d\'un contrat', () => {
  it.each([
    ['annuel plein', { type: 'ANNUAL', basketSize: 'SMALL' }, 931],
    ['découverte pleine', { type: 'DISCOVERY', basketSize: 'SMALL' }, 228],
    ['annuel au prorata', { type: 'ANNUAL', basketSize: 'SMALL', deliveredWeeks: 37 }, 703],
    ['grand panier au prorata', { type: 'ANNUAL', basketSize: 'LARGE', deliveredWeeks: 37 }, 1102.6],
    ['solidaire au prorata', { type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'SOLIDARITY', deliveredWeeks: 37 }, 140.6],
  ])('%s', (_cas, contrat, prix) => {
    expect(computeSubscriptionPrice(contrat, GRILLE)).toBe(prix);
  });
});

describe('Création du contrat', () => {
  const data = { userId: 'membre-1', type: 'ANNUAL', basketSize: 'SMALL', pricingType: 'NORMAL' };

  it('écrit les semaines de la formule pleine quand rien n\'est précisé', async () => {
    const contrat = await createSubscriptionWithNumber({ data });

    expect(contrat).toMatchObject({ deliveredWeeks: 49, price: 931, pricingGridId: 'grille-1' });
  });

  it('écrit les semaines d\'un prorata et le prix qui en découle', async () => {
    const contrat = await createSubscriptionWithNumber({ data: { ...data, deliveredWeeks: 37 } });

    expect(contrat).toMatchObject({ deliveredWeeks: 37, price: 703 });
  });

  it('prend la grille qu\'une demande a fixée à son envoi plutôt que celle de la date de début', async () => {
    const grilleDeLEnvoi = { id: 'grille-envoi', smallWeeklyPrice: 20, largeWeeklyPrice: 31 };
    const contrat = await createSubscriptionWithNumber({ data, grid: grilleDeLEnvoi });

    expect(contrat).toMatchObject({ pricingGridId: 'grille-envoi', price: 20 * 49 });
  });

  it('donne 12 semaines à une Découverte', async () => {
    const contrat = await createSubscriptionWithNumber({ data: { ...data, type: 'DISCOVERY' } });

    expect(contrat).toMatchObject({ deliveredWeeks: 12, price: 228 });
  });
});

describe('Retraits restants', () => {
  it('décompte les retraits faits des paniers du contrat', () => {
    expect(computeRemainingPickups({ deliveredWeeks: 37, pickupsDone: 5 })).toBe(32);
  });

  it('ne descend pas sous zéro', () => {
    expect(computeRemainingPickups({ deliveredWeeks: 12, pickupsDone: 13 })).toBe(0);
  });
});
