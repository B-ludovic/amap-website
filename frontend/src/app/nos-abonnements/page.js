import SubscriptionsClient from './SubscriptionsClient';
import { fetchPricing } from '../../lib/pricing';
import { parisYear } from '../../lib/format';

// Les prix partent dans le HTML : les robots des moteurs n'exécutent pas le JavaScript.
// La saison se lit ici, au serveur : le navigateur du visiteur n'est pas forcément à Paris.
export default async function SubscriptionsPage() {
  return <SubscriptionsClient pricing={await fetchPricing()} season={parisYear()} />;
}
