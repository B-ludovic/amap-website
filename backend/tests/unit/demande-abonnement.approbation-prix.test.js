/* Une demande approuvée crée le contrat qu'elle a fixé à son envoi : période,
   paniers, et grille du premier jour lue à l'envoi. Un contrat vivant qui recouvre cette
   période bloque l'approbation, une période déjà finie aussi. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

// `statutEnBase` : ce que voit la transaction, qu'une autre approbation a pu changer après la lecture.
const { base } = vi.hoisted(() => ({
  base: { creations: [], contrats: [], demande: null, statutEnBase: null, verrous: [], approbations: [], lectures: [] },
}));

// Grille lue à l'envoi ; une grille programmée ensuite pour janvier ne la remplace pas.
const GRILLE_DE_L_ENVOI = { id: 'grille-envoi', smallWeeklyPrice: 19, largeWeeklyPrice: 29.8 };

const DEBUT_2027 = new Date('2026-12-31T23:00:00.000Z');
const FIN_2027 = new Date('2027-12-31T22:59:59.999Z');

const RENOUVELLEMENT_2027 = {
  id: 'demande-0001',
  userId: 'user-0001',
  type: 'ANNUAL',
  basketSize: 'SMALL',
  pricingType: 'NORMAL',
  paymentType: '4',
  status: 'PENDING',
  createdAt: new Date('2026-12-03T10:00:00Z'),
  contractStart: DEBUT_2027,
  contractEnd: FIN_2027,
  deliveredWeeks: 49,
  pricingGrid: GRILLE_DE_L_ENVOI,
};

const contrat = (status, startDate, endDate, userId = 'user-0001') => ({
  userId,
  status,
  subscriptionNumber: 'SUB-0000-001',
  startDate: new Date(startDate),
  endDate: new Date(endDate),
});

const CONTRAT_2026 = (status) => contrat(status, '2026-01-06T23:00:00.000Z', '2026-12-31T22:59:59.999Z');
const CONTRAT_2027 = (status) => contrat(status, DEBUT_2027, FIN_2027);

vi.mock('../../src/services/email.service.js', () => ({
  default: { sendSubscriptionConfirmation: async () => ({ success: true }) },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));
vi.mock('../../src/services/contract.service.js', () => ({ default: {} }));
vi.mock('../../src/services/pricingGrid.service.js', () => ({ findGridInForce: async () => ({}) }));

const transaction = {
  $executeRaw: async (morceaux, ...valeurs) => { base.verrous.push({ sql: morceaux.join('?'), valeurs }); },
  subscription: {
    findFirst: async ({ where }) => base.contrats.find((c) => (
      c.userId === where.userId
      && where.status.in.includes(c.status)
      && c.startDate <= where.startDate.lte
      && c.endDate >= where.endDate.gte
    )) ?? null,
  },
  subscriptionRequest: {
    updateMany: async ({ where, data }) => {
      const approuvable = where.id === base.demande.id && base.statutEnBase !== where.status.not;
      if (approuvable) base.approbations.push(data);
      return { count: approuvable ? 1 : 0 };
    },
  },
};

vi.mock('../../src/services/subscriptionNumber.service.js', () => ({
  createSubscriptionWithNumber: async (args) => {
    await args.guard(transaction);
    base.creations.push(args);
    return { id: 'contrat-0001', subscriptionNumber: 'SUB-2027-001', ...args.data };
  },
}));

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    subscriptionRequest: {
      findUnique: async (requete) => {
        base.lectures.push(requete);
        return base.demande;
      },
      update: async ({ data }) => data,
    },
    user: {
      findUnique: async () => ({
        id: 'user-0001',
        email: 'camille@example.org',
        firstName: 'Camille',
        lastName: 'Martin',
        emailVerified: true,
        deletedAt: null,
      }),
    },
    pickupLocation: { findFirst: async () => ({ id: 'point-0001' }) },
  },
}));

const { approveAndCreateSubscription } = await import('../../src/controllers/subscription-requests.controller.js');

const approuver = (corps = {}) => appeler(approveAndCreateSubscription, {
  params: { id: 'demande-0001' },
  body: corps,
  user: { id: 'admin-0001' },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  base.creations = [];
  base.contrats = [];
  base.verrous = [];
  base.approbations = [];
  base.lectures = [];
  base.demande = { ...RENOUVELLEMENT_2027 };
  base.statutEnBase = 'PENDING';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Contrat créé par l\'approbation', () => {
  it('reprend la période et les paniers de la demande, et se rattache à elle', async () => {
    const { statut } = await approuver();

    expect(statut).toBe(201);
    expect(base.creations).toHaveLength(1);
    expect(base.creations[0].data).toMatchObject({
      requestId: 'demande-0001',
      startDate: DEBUT_2027,
      endDate: FIN_2027,
      deliveredWeeks: 49,
    });
  });

  it('prix à la grille lue à l\'envoi, et non à celle du premier jour relue à l\'approbation', async () => {
    await approuver();

    expect(base.lectures[0]).toMatchObject({ include: { pricingGrid: true } });
    expect(base.creations[0].grid).toBe(GRILLE_DE_L_ENVOI);
  });

  it('passe la demande à APPROVED dans la transaction, sous le verrou de l\'adhérent', async () => {
    await approuver();

    expect(base.verrous).toEqual([{ sql: 'SELECT pg_advisory_xact_lock(hashtext(?))', valeurs: ['user-0001'] }]);
    expect(base.approbations).toEqual([expect.objectContaining({ status: 'APPROVED', processedBy: 'admin-0001' })]);
  });

  it('garde le prorata fixé à l\'envoi', async () => {
    base.demande = {
      ...RENOUVELLEMENT_2027,
      contractStart: new Date('2027-03-16T23:00:00.000Z'),
      deliveredWeeks: 39,
    };

    await approuver();

    expect(base.creations[0].data).toMatchObject({
      startDate: new Date('2027-03-16T23:00:00.000Z'),
      endDate: FIN_2027,
      deliveredWeeks: 39,
    });
  });
});

describe('Tarif choisi à l\'approbation', () => {
  it('reprend le tarif de la demande quand l\'administration n\'en choisit pas', async () => {
    await approuver();

    expect(base.creations[0].data.pricingType).toBe('NORMAL');
    expect(base.approbations[0].pricingType).toBe('NORMAL');
  });

  it('crée le contrat au tarif solidaire choisi, et la demande le prend aussi', async () => {
    const { statut } = await approuver({ pricingType: 'SOLIDARITY' });

    expect(statut).toBe(201);
    expect(base.creations[0].data.pricingType).toBe('SOLIDARITY');
    expect(base.creations[0].grid).toBe(GRILLE_DE_L_ENVOI);
    expect(base.approbations[0].pricingType).toBe('SOLIDARITY');
  });

  it('refuse un tarif inconnu, sans rien créer', async () => {
    const { statut, message } = await approuver({ pricingType: 'GRATUIT' });

    expect(statut).toBe(400);
    expect(message).toBe('Type de tarification invalide');
    expect(base.creations).toEqual([]);
    expect(base.approbations).toEqual([]);
  });
});

describe('Demande périmée ou déjà traitée', () => {
  it('approuve encore le 31 décembre 2027 au soir, heure de Paris', async () => {
    vi.setSystemTime(new Date('2027-12-31T22:30:00Z'));

    expect((await approuver()).statut).toBe(201);
  });

  it('refuse une demande dont la période a pris fin', async () => {
    vi.setSystemTime(new Date('2027-12-31T23:00:00Z'));

    const { statut, message } = await approuver();

    expect(statut).toBe(409);
    expect(message).toBe('La période de cette demande a pris fin le 31 décembre 2027 : l\'adhérent doit envoyer une nouvelle demande.');
    expect(base.creations).toEqual([]);
  });

  it('refuse la demande qu\'une autre approbation a passée à APPROVED depuis sa lecture', async () => {
    base.statutEnBase = 'APPROVED';

    const { statut, message } = await approuver();

    expect(statut).toBe(409);
    expect(message).toBe('Cette demande a déjà été approuvée');
    expect(base.creations).toEqual([]);
  });
});

describe('Chevauchement avec un contrat existant', () => {
  it.each(['ACTIVE', 'PAUSED', 'PENDING'])('accepte en décembre le renouvellement d\'un contrat %s de l\'année qui finit', async (status) => {
    base.contrats = [CONTRAT_2026(status)];

    const { statut } = await approuver();

    expect(statut).toBe(201);
    expect(base.creations).toHaveLength(1);
  });

  it.each(['ACTIVE', 'PAUSED', 'PENDING'])('refuse un second contrat sur la même année quand le premier est %s', async (status) => {
    base.contrats = [CONTRAT_2026('ACTIVE'), CONTRAT_2027(status)];

    const { statut, message } = await approuver();

    expect(statut).toBe(409);
    expect(message).toBe('Cet utilisateur a déjà un contrat sur cette période (n° SUB-0000-001, jusqu\'au 31 décembre 2027)');
    expect(base.creations).toEqual([]);
  });

  it('refuse un prorata qui commence avant la fin d\'un contrat en cours', async () => {
    base.contrats = [contrat('ACTIVE', '2027-01-05T23:00:00.000Z', FIN_2027)];
    base.demande = { ...RENOUVELLEMENT_2027, contractStart: new Date('2027-03-16T23:00:00.000Z'), deliveredWeeks: 39 };

    expect((await approuver()).statut).toBe(409);
  });

  it.each(['EXPIRED', 'CANCELLED'])('ignore un contrat %s de la même année', async (status) => {
    base.contrats = [CONTRAT_2027(status)];

    expect((await approuver()).statut).toBe(201);
  });

  it('ignore le contrat d\'un autre adhérent', async () => {
    base.contrats = [contrat('ACTIVE', DEBUT_2027, FIN_2027, 'user-0002')];

    expect((await approuver()).statut).toBe(201);
  });
});
