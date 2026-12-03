import { headers } from 'next/headers';
import JsonLd from '../../components/JsonLd';
import { fetchPricing, fetchCalendar, showcasePricing, offersJsonLd } from '../../lib/pricing';

export const metadata = {
  title: 'Nos abonnements',
  description: "Les formules d'abonnement de l'AMAP de Clamart : panier hebdomadaire de légumes bio et de saison, engagement annuel ou découverte de 3 mois, avec un tarif solidaire pour les budgets contraints.",
};

export default async function Layout({ children }) {
  const [pricing, calendar] = await Promise.all([fetchPricing(), fetchCalendar()]);
  const offers = offersJsonLd(showcasePricing(pricing, calendar), calendar);
  const nonce = (await headers()).get('x-nonce') ?? '';

  return (
    <>
      {offers && <JsonLd data={offers} nonce={nonce} />}
      {children}
    </>
  );
}
