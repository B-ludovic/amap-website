import BecomeProducerClient from './BecomeProducerClient';
import { MAIN_FARM_PARTNERSHIP_START } from '../../constants/association';
import { yearsSinceMonth } from '../../lib/format';
import { fetchPublicProducers } from '../../lib/producers';
import { partnerPhoto } from '../../lib/partnership';

/* Les années de partenariat se comptent ici, au serveur, à l'heure de Paris : le
   HTML et le navigateur affichent le même nombre. revalidate garde le compte à
   jour si la page cesse un jour d'être rendue à chaque visite. */
export const revalidate = 86400;

export default async function BecomeProducerPage() {
  const producers = await fetchPublicProducers();

  return (
    <BecomeProducerClient
      partnerYears={yearsSinceMonth(MAIN_FARM_PARTNERSHIP_START)}
      partnerPhoto={partnerPhoto(producers)}
    />
  );
}
