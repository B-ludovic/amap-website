import { SIZES, SUBSCRIPTIONS } from '../constants/subscriptions';
import { organizationJsonLd, SITE_URL } from '../constants/structuredData';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

/* Cinq minutes de cache : un prix ou une fenêtre d'inscription change à minuit,
   la vitrine suit dans la foulée. Sans réponse, null : la page n'affiche aucun
   prix plutôt qu'un prix inventé. */
async function readApi(path, pick) {
  try {
    const res = await fetch(`${API_URL}${path}`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    return pick((await res.json()).data) ?? null;
  } catch {
    return null;
  }
}

// Grille du jour, à semaines pleines.
export const fetchPricing = () => readApi('/subscriptions/pricing', (data) => data?.pricing);

// Formules ouvertes aujourd'hui, leur période et leurs prix (GET /subscription-requests/calendar).
export const fetchCalendar = () => readApi('/subscription-requests/calendar', (data) => data?.offers);

/* Prix de chaque formule telle qu'elle se vend aujourd'hui : en décembre,
   l'annuel de l'année suivante ; en septembre, la Découverte d'octobre. Le
   reste du temps, la grille du jour, un prorata n'étant pas le prix de la formule. */
export function showcasePricing(pricing, offers) {
  return Object.fromEntries(['ANNUAL', 'DISCOVERY'].map((type) => {
    const offer = offers?.[type];
    return [type, offer?.open && offer.mode === 'FULL' ? offer.pricing : pricing?.[type] ?? null];
  }));
}

/* Un abonnement AMAP n'est pas un produit qu'on ajoute à un panier : c'est une
   part de récolte réservée pour une saison. Le déclarer en Offer donne aux
   moteurs le prix, la durée et le lieu de retrait. Une formule hors de sa
   période d'inscription est déclarée indisponible, avec sa date de réouverture. */
function offerFor(subscription, prices, offer) {
  const size = SIZES[subscription.size];

  return {
    '@type': 'Offer',
    name: `${subscription.name} — ${size.name} (${size.weight})`,
    description: `${subscription.duration}, distribution chaque mercredi de 18h15 à 19h15 au point de retrait de Clamart. Tarif solidaire : ${prices.priceSolidarity.toFixed(2)} €.`,
    price: prices.price.toFixed(2),
    priceCurrency: 'EUR',
    availability: offer.open ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    ...(!offer.open && { availabilityStarts: offer.opensAt }),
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

/* Sans grille ou sans calendrier, pas d'offre : un prix ou une disponibilité
   faux se propagent dans les moteurs bien après correction. */
export function offersJsonLd(pricing, offers) {
  const listed = SUBSCRIPTIONS.filter((subscription) => (
    pricing?.[subscription.type]?.[subscription.size] && offers?.[subscription.type]
  ));
  if (listed.length === 0) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'OfferCatalog',
    '@id': `${SITE_URL}/nos-abonnements#offres`,
    name: "Abonnements de l'AMAP Aux P'tits Pois à Clamart",
    description: "Paniers hebdomadaires de légumes bio et de saison, retirés chaque mercredi à Clamart (92140).",
    numberOfItems: listed.length,
    itemListElement: listed.map((subscription) => (
      offerFor(subscription, pricing[subscription.type][subscription.size], offers[subscription.type])
    )),
  };
}
