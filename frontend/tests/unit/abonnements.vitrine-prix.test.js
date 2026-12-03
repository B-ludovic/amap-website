/* La vitrine des abonnements lit ses prix dans la grille du serveur : aucune
   copie dans le code, et sans grille, ni prix affiché ni offre déclarée. */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { SIZES, SUBSCRIPTIONS } from '../../src/constants/subscriptions';
import { fetchPricing, offersJsonLd } from '../../src/lib/pricing';

// Forme de GET /subscriptions/pricing, pour une grille à 21 € / 32 €.
const GRILLE = {
  ANNUAL: {
    SMALL: { weeks: 49, weeklyPrice: 21, price: 1029, priceSolidarity: 205.8 },
    LARGE: { weeks: 49, weeklyPrice: 32, price: 1568, priceSolidarity: 313.6 },
  },
  DISCOVERY: {
    SMALL: { weeks: 12, weeklyPrice: 21, price: 252, priceSolidarity: 50.4 },
    LARGE: { weeks: 12, weeklyPrice: 32, price: 384, priceSolidarity: 76.8 },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Prix des abonnements sur la vitrine', () => {
  it('aucun prix n\'est écrit dans les constantes', () => {
    expect(JSON.stringify({ SIZES, SUBSCRIPTIONS })).not.toMatch(/price|weekly|€/i);
  });

  it('déclare aux moteurs les prix de la grille reçue', () => {
    const offres = offersJsonLd(GRILLE).itemListElement;

    expect(offres.map((offre) => offre.price)).toEqual(['1029.00', '1568.00', '252.00', '384.00']);
    const annuelGrand = offres.find((offre) => offre.name.startsWith('Abonnement annuel — Grand panier'));
    expect(annuelGrand.description).toContain('Tarif solidaire : 313.60 €');
    expect(annuelGrand.eligibleQuantity.value).toBe(49);
  });

  it('ne déclare aucune offre sans grille', () => {
    expect(offersJsonLd(null)).toBeNull();
  });

  it('lit la grille du jour sur l\'API', async () => {
    const appel = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { pricing: GRILLE } }) });
    vi.stubGlobal('fetch', appel);

    expect(await fetchPricing()).toBe(GRILLE);
    expect(appel.mock.calls[0][0]).toMatch(/\/subscriptions\/pricing$/);
  });

  it.each([
    ['répond en erreur', () => vi.fn().mockResolvedValue({ ok: false })],
    ['ne répond pas', () => vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))],
  ])('ne rend aucune grille quand l\'API %s', async (_cas, faux) => {
    vi.stubGlobal('fetch', faux());

    expect(await fetchPricing()).toBeNull();
  });
});
