/* L'export de la liste d'émargement passe par la fabrique CSV commune : mêmes
   colonnes, retrait lu à l'heure de Paris, téléphone international en texte. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { appeler } from '../helpers/expressFactice.js';

const { base } = vi.hoisted(() => ({ base: { contrats: [] } }));

const PANIER = { id: 'panier-1', distributionDate: new Date('2026-12-09T17:00:00.000Z') };

vi.mock('../../src/config/database.js', () => ({
  prisma: {
    weeklyBasket: { findUnique: async ({ where }) => (where.id === PANIER.id ? PANIER : null) },
    subscription: { findMany: async () => base.contrats },
  },
}));
vi.mock('../../src/services/audit.service.js', () => ({ logAudit: async () => {} }));

const { exportDistributionList } = await import('../../src/controllers/distribution.controller.js');

const lignes = (csv) => csv.replace(/^﻿/, '').split('\r\n')
  .map((ligne) => ligne.slice(1, -1).split('";"'));

beforeEach(() => {
  base.contrats = [
    {
      subscriptionNumber: 'SUB-2026-001',
      basketSize: 'SMALL',
      user: { lastName: 'Diallo', firstName: 'Awa', email: 'awa@example.org', phone: '+33612345678' },
      pickups: [{ wasPickedUp: true, pickedUpAt: new Date('2026-12-09T18:15:00.000Z'), notes: 'Pour sa voisine' }],
    },
    {
      subscriptionNumber: 'SUB-2026-002',
      basketSize: 'LARGE',
      user: { lastName: 'Martin', firstName: 'Léo', email: 'leo@example.org', phone: null },
      pickups: [],
    },
  ];
});

describe('Export CSV de la liste d\'émargement', () => {
  it('sort une ligne par abonné, colonnes séparées par un point-virgule', async () => {
    const { corps, entetes } = await appeler(exportDistributionList, { params: { weeklyBasketId: 'panier-1' } });

    expect(entetes['Content-Disposition']).toBe('attachment; filename="distribution_2026-12-09.csv"');
    expect(corps.startsWith('﻿"N° abonnement";"Nom";')).toBe(true);
    expect(lignes(corps)).toEqual([
      ['N° abonnement', 'Nom', 'Prénom', 'Email', 'Téléphone', 'Panier', 'Récupéré', 'Heure de récupération', 'Notes'],
      ['SUB-2026-001', 'Diallo', 'Awa', 'awa@example.org', '\'+33612345678', 'Petit', 'Oui', '09/12/2026 19:15:00', 'Pour sa voisine'],
      ['SUB-2026-002', 'Martin', 'Léo', 'leo@example.org', '', 'Grand', 'Non', '', ''],
    ]);
  });

  it('répond 404 sur un panier inconnu', async () => {
    const { statut } = await appeler(exportDistributionList, { params: { weeklyBasketId: 'inconnu' } });

    expect(statut).toBe(404);
  });
});
