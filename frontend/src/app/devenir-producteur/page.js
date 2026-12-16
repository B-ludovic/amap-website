import BecomeProducerClient from './BecomeProducerClient';
import { MAIN_FARM_PARTNERSHIP_START } from '../../constants/association';
import { yearsSinceMonth } from '../../lib/format';

/* Les années de partenariat se comptent ici, au serveur, à l'heure de Paris : le
   HTML et le navigateur affichent le même nombre. revalidate garde le compte à
   jour si la page cesse un jour d'être rendue à chaque visite. */
export const revalidate = 86400;

export default function BecomeProducerPage() {
  return <BecomeProducerClient partnerYears={yearsSinceMonth(MAIN_FARM_PARTNERSHIP_START)} />;
}
