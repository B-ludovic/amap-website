/* La vitrine des abonnements lit ses prix et ses fenêtres d'inscription sur le
   serveur : aucune copie dans le code, et sans grille ni calendrier, ni prix
   affiché ni offre déclarée. */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SIZES, SUBSCRIPTIONS } from '../../src/constants/subscriptions';
import { fetchPricing, fetchCalendar, showcasePricing, offersJsonLd } from '../../src/lib/pricing';
import { sellingSeason } from '../../src/lib/subscriptionCalendar';

// Forme de GET /subscriptions/pricing, pour une grille du jour à 21 € / 32 €.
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

// Formes de GET /subscription-requests/calendar.
const ANNUEL_JANVIER = {
  SMALL: { weeks: 49, weeklyPrice: 22, price: 1078, priceSolidarity: 215.6 },
  LARGE: { weeks: 49, weeklyPrice: 33, price: 1617, priceSolidarity: 323.4 },
};
const ANNUEL_DECEMBRE = {
  type: 'ANNUAL', open: true, mode: 'FULL',
  contractStart: '2026-12-31T23:00:00.000Z', contractEnd: '2027-12-31T22:59:59.999Z', deliveredWeeks: 49,
  pricing: ANNUEL_JANVIER,
};
const ANNUEL_PRORATA = {
  type: 'ANNUAL', open: true, mode: 'PRORATA',
  contractStart: '2026-04-07T22:00:00.000Z', contractEnd: '2026-12-31T22:59:59.999Z', deliveredWeeks: 34,
  pricing: {
    SMALL: { weeks: 34, weeklyPrice: 21, price: 714, priceSolidarity: 142.8 },
    LARGE: { weeks: 34, weeklyPrice: 32, price: 1088, priceSolidarity: 217.6 },
  },
};
const DECOUVERTE_SEPTEMBRE = {
  type: 'DISCOVERY', open: true, mode: 'FULL',
  contractStart: '2026-09-30T22:00:00.000Z', contractEnd: '2026-12-31T22:59:59.999Z', deliveredWeeks: 12,
  pricing: {
    SMALL: { weeks: 12, weeklyPrice: 21.5, price: 258, priceSolidarity: 51.6 },
    LARGE: { weeks: 12, weeklyPrice: 32.5, price: 390, priceSolidarity: 78 },
  },
};
const DECOUVERTE_FERMEE = { type: 'DISCOVERY', open: false, opensAt: '2027-08-31T22:00:00.000Z' };

const DECEMBRE = { ANNUAL: ANNUEL_DECEMBRE, DISCOVERY: DECOUVERTE_FERMEE };

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../src/${chemin}`, import.meta.url)), 'utf8');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Formules de la vitrine', () => {
  it('aucun prix ni état d\'ouverture n\'est écrit dans les constantes', () => {
    expect(JSON.stringify({ SIZES, SUBSCRIPTIONS })).not.toMatch(/price|weekly|€|comingSoon/i);
  });

  it('la page ne grise plus la Découverte en dur', () => {
    const source = lire('app/nos-abonnements/SubscriptionsClient.js');

    expect(source).not.toMatch(/comingSoon|is-soon|Bientôt disponible/);
    expect(source).toContain('isClosed(offers, plan.type)');
  });

  // Ses bénéficiaires sont adressés par le Secours Catholique : la vitrine n'en parle pas
  it.each(['app/nos-abonnements/SubscriptionsClient.js', 'app/nos-abonnements/layout.js'])(
    '%s ne mentionne pas le tarif solidaire',
    (chemin) => {
      expect(lire(chemin)).not.toMatch(/solidari|Secours Catholique/i);
    },
  );
});

describe('Prix affichés', () => {
  it('en décembre, prend l\'annuel de l\'année vendue et la Découverte du jour', () => {
    const prix = showcasePricing(GRILLE, DECEMBRE);

    expect(prix.ANNUAL).toBe(ANNUEL_JANVIER);
    expect(prix.DISCOVERY).toBe(GRILLE.DISCOVERY);
  });

  it('en cours d\'année, garde le prix de l\'année pleine plutôt que le prorata', () => {
    expect(showcasePricing(GRILLE, { ANNUAL: ANNUEL_PRORATA, DISCOVERY: DECOUVERTE_FERMEE }).ANNUAL)
      .toBe(GRILLE.ANNUAL);
  });

  it('en septembre, prend la Découverte d\'octobre', () => {
    expect(showcasePricing(GRILLE, { ANNUAL: ANNUEL_PRORATA, DISCOVERY: DECOUVERTE_SEPTEMBRE }).DISCOVERY)
      .toBe(DECOUVERTE_SEPTEMBRE.pricing);
  });

  it('sans calendrier, se rabat sur la grille du jour', () => {
    expect(showcasePricing(GRILLE, null)).toEqual(GRILLE);
    expect(showcasePricing(null, null)).toEqual({ ANNUAL: null, DISCOVERY: null });
  });
});

describe('Saison annoncée par le bandeau', () => {
  it('annonce l\'année suivante dès décembre', () => {
    expect(sellingSeason(DECEMBRE, new Date('2026-12-03T10:00:00Z'))).toBe(2027);
  });

  it('annonce l\'année en cours le reste du temps', () => {
    expect(sellingSeason({ ANNUAL: ANNUEL_PRORATA }, new Date('2026-04-03T10:00:00Z'))).toBe(2026);
  });

  it('se rabat sur l\'année civile à Paris sans calendrier', () => {
    expect(sellingSeason(null, new Date('2026-12-31T23:30:00Z'))).toBe(2027);
  });
});

describe('Offres déclarées aux moteurs', () => {
  it('déclare les prix reçus et la disponibilité du calendrier', () => {
    const offres = offersJsonLd(showcasePricing(GRILLE, DECEMBRE), DECEMBRE).itemListElement;

    expect(offres.map((offre) => offre.price)).toEqual(['1078.00', '1617.00', '252.00', '384.00']);
    const annuelGrand = offres.find((offre) => offre.name.startsWith('Abonnement annuel — Grand panier'));
    expect(annuelGrand.eligibleQuantity.value).toBe(49);
    expect(annuelGrand.availability).toBe('https://schema.org/InStock');
    expect(annuelGrand).not.toHaveProperty('availabilityStarts');
  });

  it('ne déclare pas le tarif solidaire', () => {
    const offres = offersJsonLd(showcasePricing(GRILLE, DECEMBRE), DECEMBRE).itemListElement;

    expect(JSON.stringify(offres)).not.toMatch(/solidaire|323\.40/i);
  });

  it('déclare une formule fermée indisponible jusqu\'à sa réouverture', () => {
    const decouverte = offersJsonLd(GRILLE, DECEMBRE).itemListElement
      .find((offre) => offre.name.startsWith('Abonnement découverte'));

    expect(decouverte.availability).toBe('https://schema.org/OutOfStock');
    expect(decouverte.availabilityStarts).toBe('2027-08-31T22:00:00.000Z');
  });

  it('déclare la Découverte disponible en septembre', () => {
    const offres = offersJsonLd(GRILLE, { ANNUAL: ANNUEL_PRORATA, DISCOVERY: DECOUVERTE_SEPTEMBRE }).itemListElement;

    expect(offres.every((offre) => offre.availability === 'https://schema.org/InStock')).toBe(true);
  });

  it.each([
    ['sans grille', null, DECEMBRE],
    ['sans calendrier', GRILLE, null],
  ])('ne déclare aucune offre %s', (_cas, grille, calendrier) => {
    expect(offersJsonLd(grille, calendrier)).toBeNull();
  });

  it('ne déclare que les formules dont le prix est connu', () => {
    const catalogue = offersJsonLd({ ANNUAL: ANNUEL_JANVIER, DISCOVERY: null }, DECEMBRE);

    expect(catalogue.numberOfItems).toBe(2);
    expect(catalogue.itemListElement.every((offre) => offre.name.startsWith('Abonnement annuel'))).toBe(true);
  });
});

describe('Lecture sur l\'API', () => {
  it.each([
    ['la grille du jour', fetchPricing, /\/subscriptions\/pricing$/, { pricing: GRILLE }, GRILLE],
    ['le calendrier', fetchCalendar, /\/subscription-requests\/calendar$/, { offers: DECEMBRE }, DECEMBRE],
  ])('lit %s', async (_cas, lecture, chemin, data, attendu) => {
    const appel = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data }) });
    vi.stubGlobal('fetch', appel);

    expect(await lecture()).toBe(attendu);
    expect(appel.mock.calls[0][0]).toMatch(chemin);
  });

  it.each([
    ['répond en erreur', () => vi.fn().mockResolvedValue({ ok: false })],
    ['ne répond pas', () => vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))],
  ])('ne rend ni grille ni calendrier quand l\'API %s', async (_cas, faux) => {
    vi.stubGlobal('fetch', faux());

    expect(await fetchPricing()).toBeNull();
    expect(await fetchCalendar()).toBeNull();
  });
});
