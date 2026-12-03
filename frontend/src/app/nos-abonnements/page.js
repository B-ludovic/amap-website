import SubscriptionsClient from './SubscriptionsClient';
import { fetchPricing } from '../../lib/pricing';

// Les prix partent dans le HTML : les robots des moteurs n'exécutent pas le JavaScript.
export default async function SubscriptionsPage() {
  return <SubscriptionsClient pricing={await fetchPricing()} />;
}
