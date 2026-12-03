import SubscriptionsClient from './SubscriptionsClient';
import { fetchPricing, fetchCalendar, showcasePricing } from '../../lib/pricing';
import { sellingSeason } from '../../lib/subscriptionCalendar';

// Les prix partent dans le HTML : les robots des moteurs n'exécutent pas le JavaScript.
// La saison se lit ici, au serveur : le navigateur du visiteur n'est pas forcément à Paris.
export default async function SubscriptionsPage() {
  const [pricing, offers] = await Promise.all([fetchPricing(), fetchCalendar()]);

  return (
    <SubscriptionsClient
      pricing={showcasePricing(pricing, offers)}
      offers={offers}
      season={sellingSeason(offers)}
    />
  );
}
