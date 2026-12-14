/* Règlement d'un autre contrat, en 1 ou 2 fois. Le 1er tombe à la première
   livraison commandée, le 2e un mois plus tard à la signature, ou à la date que
   l'équipe fixe en acceptant une commande d'avant la signature. Le navigateur
   applique la même règle (lib/extraContractOrder.js). */

// En 2 fois : le 1er arrondi à l'euro, le 2e prend le reste (147,30 € → 74 € puis 73,30 €).
export function splitInTwo(totalCents) {
  const first = Math.round(totalCents / 200) * 100;
  return [first, totalCents - first];
}

// 2 fois seulement si chaque part vaut quelque chose.
export function canPayInTwo(totalCents) {
  const [first, second] = splitInTwo(totalCents);
  return first > 0 && second > 0;
}

// Jours « AAAA-MM-JJ ». Un mois après : même quantième, ramené au dernier jour du mois (31 janvier → 28 ou 29 février).
export function addMonths(day, months) {
  const [year, month, date] = day.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDate = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const pad = (value) => String(value).padStart(2, '0');
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(date, lastDate))}`;
}

// Le 2e règlement tombe 1 à 2 mois après la première livraison commandée, bornes comprises.
export const secondPaymentWindow = (firstDeliveryDay) => ({
  from: addMonths(firstDeliveryDay, 1),
  to: addMonths(firstDeliveryDay, 2),
});

/* Payé : chaque règlement en main ou remis à la ferme (chèque), ou reçu (virement),
   comme le « Réglé » des légumes. Attendu, rejeté, manquant, rendu ou annulé : en attente. */
const SETTLED = ['RECEIVED', 'REMITTED'];

export const isPaid = (payments) => payments.length > 0 && payments.every((payment) => SETTLED.includes(payment.status));
