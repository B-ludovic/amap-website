import { headers } from 'next/headers';
import JsonLd from '../../components/JsonLd';

const faqSchema = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'Comment fonctionne un abonnement AMAP ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "En rejoignant Aux P'tits Pois, vous vous engagez sur une année à recevoir chaque semaine un panier de légumes frais et de saison, cultivés par nos producteurs partenaires. Vous venez récupérer votre panier chaque mercredi de 18h15 à 19h15 au point de retrait. C'est un engagement mutuel : vous soutenez le producteur en avance, et il vous garantit des produits de qualité tout au long de l'année."
      }
    },
    {
      '@type': 'Question',
      name: 'Combien de paniers vais-je recevoir par an ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Vous recevrez 49 paniers par an. L'AMAP ferme 3 semaines dans l'année (congés, jours fériés, etc.), ce qui correspond à 52 semaines moins 3 semaines de fermeture. Vous serez prévenu(e) à l'avance par email et newsletter lors de chaque période de fermeture. Si vous nous rejoignez en cours d'année, votre abonnement annuel court jusqu'au 31 décembre : vous recevez les paniers qui restent d'ici là, et vous ne payez que ceux-là."
      }
    },
    {
      '@type': 'Question',
      name: 'Puis-je mettre mon abonnement en pause ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Oui, il est possible de mettre votre abonnement en pause jusqu'à 2 semaines par an, par exemple pour des vacances. La demande se fait auprès de l'équipe de l'AMAP qui gérera la pause depuis l'interface d'administration. Votre compteur de paniers restants est ajusté automatiquement."
      }
    },
    {
      '@type': 'Question',
      name: 'Les produits sont-ils toujours bio ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Pas forcément. Certains de nos producteurs partenaires sont certifiés Agriculture Biologique, d'autres sont en conversion ou ne sont pas certifiés. Sur la page « Nos producteurs », un badge signale les fermes certifiées ou en conversion."
      }
    },
    {
      '@type': 'Question',
      name: 'Le panier contient-il uniquement des légumes de saison ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Absolument. Le principe fondateur de l'AMAP est de consommer local et de saison. Le contenu du panier change donc chaque semaine en fonction des récoltes. En hiver vous trouverez carottes, poireaux, courges ; au printemps radis, salades et asperges ; en été tomates, courgettes et haricots. C'est la diversité de la nature au fil des saisons !"
      }
    },
    {
      '@type': 'Question',
      name: 'Qui décide du contenu du panier ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "C'est le producteur qui décide du contenu du panier en fonction de ses récoltes de la semaine. L'AMAP publie chaque semaine la composition du panier sur la page « Panier de la semaine » afin que vous puissiez anticiper vos recettes. Vous pouvez d'ailleurs consulter des suggestions de recettes directement basées sur le panier de la semaine sur notre site."
      }
    },
    {
      '@type': 'Question',
      name: 'Quels moyens de paiement sont acceptés ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Par chèque à l'ordre de « Les Trois Parcelles », la ferme partenaire, ou par virement sur son compte. Lors de la validation de votre abonnement, vous remettez vos chèques directement à l'équipe de l'AMAP au point de retrait ; pour un virement, l'équipe vous communique les coordonnées bancaires de la ferme, et votre numéro de contrat sert de libellé. Vous pouvez régler en 1, 2 ou 4 fois, à deux mois d'intervalle. Les modalités exactes vous seront précisées à la validation de votre contrat."
      }
    },
    {
      '@type': 'Question',
      name: "J'ai oublié mon mot de passe, que faire ?",
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Sur la page de connexion, cliquez sur « Mot de passe oublié ? ». Saisissez votre adresse email et vous recevrez un lien de réinitialisation valable 1 heure. Si vous ne recevez pas l'email, pensez à vérifier vos spams. En cas de problème persistant, contactez-nous directement via la page Contact."
      }
    },
    {
      '@type': 'Question',
      name: 'Comment renouveler mon abonnement ?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: "Les abonnements se terminent le 31 décembre, et les adhésions pour l'année suivante ouvrent le 1er décembre. Ce jour-là, vous recevez un email qui vous propose de continuer : son bouton ouvre une demande d'abonnement annuel déjà remplie avec votre formule, que vous pouvez modifier avant de l'envoyer. Vous pouvez aussi faire la demande depuis la page « Nos Abonnements », ou contacter directement l'équipe de l'AMAP par email. Une demande envoyée en décembre vaut pour toute l'année suivante. Votre historique et vos préférences seront conservés."
      }
    }
  ]
};

export const metadata = {
  title: 'Questions fréquentes',
  description: "Abonnements, contenu des paniers, permanences, paiement : les réponses aux questions courantes sur l'AMAP Aux P'tits Pois à Clamart (92140).",
};

export default async function FaqLayout({ children }) {
  const nonce = (await headers()).get('x-nonce') ?? '';

  return (
    <>
      <JsonLd data={faqSchema} nonce={nonce} />
      {children}
    </>
  );
}
