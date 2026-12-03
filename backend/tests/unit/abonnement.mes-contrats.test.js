/* L'espace adhérent reçoit le contrat qui court et, à part, le suivant déjà
   signé : en décembre, un renouvellement ne prend pas la place de l'année en
   cours. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { contrats: [] } }));

const respecte = (contrat, where) => (
  contrat.userId === where.userId
  && where.status.in.includes(contrat.status)
  && (!where.startDate?.lte || contrat.startDate <= where.startDate.lte)
  && (!where.startDate?.gt || contrat.startDate > where.startDate.gt)
  && (!where.endDate?.gte || contrat.endDate >= where.endDate.gte)
);

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscription: {
      findFirst: async ({ where, orderBy }) => {
        const sens = orderBy.startDate === 'asc' ? 1 : -1;
        return base.contrats
          .filter((contrat) => respecte(contrat, where))
          .sort((a, b) => sens * (a.startDate - b.startDate))[0] ?? null;
      },
    },
  },
}));
vi.mock('../../src/services/email.service.js', () => ({ default: {} }));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));

const { getMySubscription } = await import('../../src/controllers/subscriptions.controller.js');

const contrat = (id, status, startDate, endDate, userId = 'membre-1') => ({
  id, userId, status, startDate: new Date(startDate), endDate: new Date(endDate),
});

const ANNEE_2026 = (status) => contrat('contrat-2026', status, '2025-12-31T23:00:00.000Z', '2026-12-31T22:59:59.999Z');
const ANNEE_2027 = (status) => contrat('contrat-2027', status, '2026-12-31T23:00:00.000Z', '2027-12-31T22:59:59.999Z');

const mesContrats = async () => {
  const { corps } = await appeler(getMySubscription, { user: { id: 'membre-1' } });
  return { current: corps.data.current?.id ?? null, upcoming: corps.data.upcoming?.id ?? null, message: corps.message };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Contrat en cours et contrat à venir', () => {
  it.each(['ACTIVE', 'PENDING'])('en décembre, l\'année qui finit reste en cours et le renouvellement %s s\'annonce', async (status) => {
    base.contrats = [ANNEE_2027(status), ANNEE_2026('ACTIVE')];

    expect(await mesContrats()).toMatchObject({ current: 'contrat-2026', upcoming: 'contrat-2027' });
  });

  it('un contrat en pause reste le contrat en cours', async () => {
    base.contrats = [ANNEE_2026('PAUSED')];

    expect(await mesContrats()).toMatchObject({ current: 'contrat-2026', upcoming: null });
  });

  it('un nouvel adhérent n\'a qu\'un contrat à venir', async () => {
    base.contrats = [ANNEE_2027('ACTIVE')];

    expect(await mesContrats()).toMatchObject({ current: null, upcoming: 'contrat-2027' });
  });

  it('un prorata réglé qui commence mercredi prochain est à venir', async () => {
    base.contrats = [contrat('prorata', 'ACTIVE', '2026-12-15T23:00:00.000Z', '2026-12-31T22:59:59.999Z')];

    expect(await mesContrats()).toMatchObject({ current: null, upcoming: 'prorata' });
  });

  it('un contrat fini que la clôture n\'a pas encore passé n\'est plus en cours', async () => {
    base.contrats = [contrat('fini', 'ACTIVE', '2025-12-01T00:00:00.000Z', '2026-12-09T22:59:59.999Z')];

    expect(await mesContrats()).toMatchObject({ current: null, upcoming: null, message: 'Aucun abonnement actif' });
  });

  it('ignore les contrats annulés, expirés, et ceux d\'un autre adhérent', async () => {
    base.contrats = [
      ANNEE_2026('EXPIRED'),
      ANNEE_2027('CANCELLED'),
      contrat('autre', 'ACTIVE', '2025-12-31T23:00:00.000Z', '2026-12-31T22:59:59.999Z', 'membre-2'),
    ];

    expect(await mesContrats()).toMatchObject({ current: null, upcoming: null });
  });
});
