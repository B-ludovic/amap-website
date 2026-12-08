/* Qui s'adresse à l'équipe plutôt que de se déclarer intéressé : la personne
   dont un contrat légumes au tarif solidaire court encore ou va commencer. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const { base } = vi.hoisted(() => ({ base: { contrats: [], appels: 0 } }));

const memeAdherent = (contrat, userId) => (
  typeof userId === 'string' ? contrat.userId === userId : userId.in.includes(contrat.userId)
);

const respecte = (contrat, where) => (
  memeAdherent(contrat, where.userId)
  && contrat.pricingType === where.pricingType
  && where.status.in.includes(contrat.status)
  && contrat.endDate > where.endDate.gt
);

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscription: {
      findFirst: async ({ where }) => {
        base.appels += 1;
        return base.contrats.find((contrat) => respecte(contrat, where)) ?? null;
      },
      findMany: async ({ where }) => {
        base.appels += 1;
        return base.contrats.filter((contrat) => respecte(contrat, where)).map(({ userId }) => ({ userId }));
      },
    },
  },
}));

const { needsContact, usersNeedingContact } = await import('../../src/services/extraContract.service.js');

const MAINTENANT = new Date('2026-12-08T10:00:00Z');
const FIN_2026 = new Date('2026-12-31T22:59:59.999Z');
const FIN_2027 = new Date('2027-12-31T22:59:59.999Z');
const FIN_2025 = new Date('2025-12-31T22:59:59.999Z');

const contrat = (champs) => ({ userId: 'membre-1', pricingType: 'SOLIDARITY', status: 'ACTIVE', endDate: FIN_2026, ...champs });

beforeEach(() => {
  base.contrats = [];
  base.appels = 0;
});

describe('Contact requis', () => {
  it.each([
    ['un contrat solidaire en cours', contrat({})],
    ['un contrat solidaire en pause', contrat({ status: 'PAUSED' })],
    ['un contrat solidaire à venir, pas encore réglé', contrat({ status: 'PENDING', endDate: FIN_2027 })],
  ])('oui pour %s', async (_cas, unContrat) => {
    base.contrats = [unContrat];

    expect(await needsContact('membre-1', MAINTENANT)).toBe(true);
  });

  it.each([
    ['aucun contrat', []],
    ['un contrat au tarif normal', [contrat({ pricingType: 'NORMAL' })]],
    ['un contrat solidaire expiré', [contrat({ status: 'EXPIRED', endDate: FIN_2025 })]],
    ['un contrat solidaire annulé', [contrat({ status: 'CANCELLED' })]],
    ['un contrat solidaire encore actif dont la fin est passée', [contrat({ endDate: FIN_2025 })]],
    ['un contrat solidaire qui finit à l\'instant', [contrat({ endDate: MAINTENANT })]],
    ['le contrat solidaire d\'un autre adhérent', [contrat({ userId: 'membre-2' })]],
  ])('non pour %s', async (_cas, contrats) => {
    base.contrats = contrats;

    expect(await needsContact('membre-1', MAINTENANT)).toBe(false);
  });

  it('pose la question en une seule requête', async () => {
    base.contrats = [contrat({ pricingType: 'NORMAL' }), contrat({ status: 'PAUSED' })];

    expect(await needsContact('membre-1', MAINTENANT)).toBe(true);
    expect(base.appels).toBe(1);
  });
});

describe('Contact requis, pour la liste de l\'administration', () => {
  it('garde les adhérents de la liste dont un contrat solidaire court ou va commencer', async () => {
    base.contrats = [
      contrat({ userId: 'membre-1' }),
      contrat({ userId: 'membre-2', pricingType: 'NORMAL' }),
      contrat({ userId: 'membre-3', status: 'EXPIRED', endDate: FIN_2025 }),
      contrat({ userId: 'membre-4', status: 'PENDING', endDate: FIN_2027 }),
      contrat({ userId: 'hors-liste' }),
    ];

    const reconnus = await usersNeedingContact(['membre-1', 'membre-2', 'membre-3', 'membre-4'], MAINTENANT);

    expect([...reconnus].sort()).toEqual(['membre-1', 'membre-4']);
    expect(base.appels).toBe(1);
  });

  it('ne lit rien pour une liste vide', async () => {
    expect((await usersNeedingContact([], MAINTENANT)).size).toBe(0);
    expect(base.appels).toBe(0);
  });
});
