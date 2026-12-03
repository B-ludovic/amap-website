/* Attribution du numéro de contrat : une collision sur le numéro est retentée,
   toute autre erreur remonte au premier essai. Le P2002 a la forme que produit
   l'adapter pg, sans meta.target. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const { essais } = vi.hoisted(() => ({ essais: { issues: [], appels: 0 } }));

vi.mock('../../src/services/pricingGrid.service.js', () => ({ findGridInForce: async () => ({ id: 'grille-1' }) }));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    $transaction: async (travail) => {
      const issue = essais.issues[essais.appels];
      essais.appels += 1;
      if (issue instanceof Error) throw issue;
      return travail({
        subscription: {
          findMany: async () => [],
          create: async ({ data }) => ({ id: 'contrat-1', ...data }),
        },
      });
    },
  },
}));

const { createSubscriptionWithNumber } = await import('../../src/services/subscriptionNumber.service.js');

const unicite = (fields) => Object.assign(new Error('Unique constraint failed'), {
  code: 'P2002',
  meta: {
    modelName: 'Subscription',
    driverAdapterError: { cause: { kind: 'UniqueConstraintViolation', ...(fields && { constraint: { fields } }) } },
  },
});

beforeEach(() => {
  essais.issues = [];
  essais.appels = 0;
});

describe('Numéro de contrat', () => {
  it('retente quand un autre contrat vient de prendre le numéro', async () => {
    essais.issues = [unicite(['"subscriptionNumber"']), unicite(['"subscriptionNumber"'])];

    const contrat = await createSubscriptionWithNumber({ data: { userId: 'membre-1' } });

    expect(essais.appels).toBe(3);
    expect(contrat.subscriptionNumber).toMatch(/^SUB-\d{4}-001$/);
  });

  it('remonte la collision après cinq essais', async () => {
    essais.issues = Array.from({ length: 5 }, () => unicite(['"subscriptionNumber"']));

    await expect(createSubscriptionWithNumber({ data: {} })).rejects.toMatchObject({ code: 'P2002' });
    expect(essais.appels).toBe(5);
  });

  it.each([
    ['une autre colonne', unicite(['"userId"'])],
    ['une colonne non nommée', unicite()],
    ['une autre erreur', Object.assign(new Error('Connexion perdue'), { code: 'P1001' })],
  ])('ne retente pas %s', async (_, erreur) => {
    essais.issues = [erreur];

    await expect(createSubscriptionWithNumber({ data: {} })).rejects.toBe(erreur);
    expect(essais.appels).toBe(1);
  });
});
