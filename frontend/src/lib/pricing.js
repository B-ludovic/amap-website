import { SIZES, SUBSCRIPTIONS } from '../constants/subscriptions';
import { organizationJsonLd, SITE_URL } from '../constants/structuredData';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

/* Grille du jour, telle que le serveur la facture. Cinq minutes de cache : un
   nouveau prix entre en vigueur à minuit, la vitrine suit dans la foulée. Sans
   réponse, null : la page n'affiche aucun prix plutôt qu'un prix inventé. */
export async function fetchPricing() {
  try {
    const res = await fetch(`${API_URL}/subscriptions/pricing`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const json = await res.json();
    return json.data?.pricing ?? null;
  } catch {
    return null;
  }
}

/* Un abonnement AMAP n'est pas un produit qu'on ajoute à un panier : c'est une
   part de récolte réservée pour une saison. Le déclarer en Offer donne aux
   moteurs le prix, la durée et le lieu de retrait. Les formules à venir sont
   annoncées comme telles plutôt que présentées comme disponibles. */
function offerFor(subscription, prices) {
  const size = SIZES[subscription.size];

  return {
    '@type': 'Offer',
    name: `${subscription.name} — ${size.name} (${size.weight})`,
    description: `${subscription.duration}, distribution chaque mercredi de 18h15 à 19h15 au point de retrait de Clamart. Tarif solidaire : ${prices.priceSolidarity.toFixed(2)} €.`,
    price: prices.price.toFixed(2),
    priceCurrency: 'EUR',
    availability: subscription.comingSoon
      ? 'https://schema.org/PreOrder'
      : 'https://schema.org/InStock',
    url: `${SITE_URL}/nos-abonnements`,
    seller: { '@id': organizationJsonLd['@id'] },
    areaServed: organizationJsonLd.areaServed,
    eligibleQuantity: {
      '@type': 'QuantitativeValue',
      value: prices.weeks,
      unitText: 'semaines de distribution',
    },
  };
}

// Sans grille, pas d'offre : un prix faux se propage dans les moteurs bien après correction.
export function offersJsonLd(pricing) {
  if (!pricing) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'OfferCatalog',
    '@id': `${SITE_URL}/nos-abonnements#offres`,
    name: "Abonnements de l'AMAP Aux P'tits Pois à Clamart",
    description: "Paniers hebdomadaires de légumes bio et de saison, retirés chaque mercredi à Clamart (92140).",
    numberOfItems: SUBSCRIPTIONS.length,
    itemListElement: SUBSCRIPTIONS.map((subscription) => (
      offerFor(subscription, pricing[subscription.type][subscription.size])
    )),
  };
}
