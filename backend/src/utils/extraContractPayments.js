/* Règlement d'une commande épicerie, en 1 ou 2 fois. Le 1er tombe à la première
   livraison commandée, le 2e à la livraison que l'équipe a désignée dans la
   saison. Le navigateur applique la même règle (lib/extraContractOrder.js). */

// En 2 fois : le 1er arrondi à l'euro, le 2e prend le reste (147,30 € → 74 € puis 73,30 €).
export function splitInTwo(totalCents) {
  const first = Math.round(totalCents / 200) * 100;
  return [first, totalCents - first];
}

// 2 fois seulement si la livraison du 2e règlement suit la première livraison commandée, et si chaque part vaut quelque chose.
export function canPayInTwo({ totalCents, firstDelivery, secondPaymentDelivery }) {
  if (!firstDelivery || !secondPaymentDelivery) return false;
  if (secondPaymentDelivery.getTime() <= firstDelivery.getTime()) return false;
  const [first, second] = splitInTwo(totalCents);
  return first > 0 && second > 0;
}
