import { MONTHS_SHORT, dayMonth, euro, euroRound, toDate } from './format';

const LIVE = ['PENDING', 'ACCEPTED'];

export const cellKey = (productId, dateId) => `${productId}|${dateId}`;

// Deux chiffres au plus : le serveur borne la quantité à 99.
export const cleanQuantity = (value) => String(value ?? '').replace(/\D/g, '').slice(0, 2);

const quantityOf = (quantities, productId, dateId) => Number(quantities[cellKey(productId, dateId)] || 0);

/* Seules comptent les cases de la saison telle qu'elle vient d'être lue : une
   saisie restée sur une date ou un produit retiré entre-temps n'est ni envoyée
   ni additionnée. */
export function cellsTotal(products, dates, quantities) {
  let cents = 0;
  let chosen = 0;
  for (const product of products) {
    let picked = false;
    for (const date of dates) {
      const quantity = quantityOf(quantities, product.id, date.id);
      cents += quantity * product.unitPriceCents;
      if (quantity) picked = true;
    }
    if (picked) chosen += 1;
  }
  return { cents, chosen };
}

export function orderLines(season, quantities) {
  const lines = [];
  for (const product of season.products) {
    for (const date of season.dates) {
      const quantity = quantityOf(quantities, product.id, date.id);
      if (quantity) lines.push({ productId: product.id, dateId: date.id, quantity });
    }
  }
  return lines;
}

// En 2 fois : le 1er arrondi à l'euro, le 2e prend le reste ; même règle que le serveur (utils/extraContractPayments.js).
export function splitInTwo(totalCents) {
  const first = Math.round(totalCents / 200) * 100;
  return [first, totalCents - first];
}

/* Règlement de la commande saisie : le 1er tombe à la première livraison
   commandée, le 2e à la livraison désignée dans la saison, seulement si elle la
   suit et si chaque part vaut quelque chose. */
export function paymentPlan(season, quantities, wanted) {
  const totalCents = cellsTotal(season.products, season.dates, quantities).cents;
  const first = season.dates.find((date) => cellsTotal(season.products, [date], quantities).cents > 0) ?? null;
  const second = season.secondPaymentDate ?? null;
  const offersTwo = season.maxPaymentCount >= 2 && Boolean(second);
  const secondTooEarly = Boolean(offersTwo && first && toDate(second.date) <= toDate(first.date));
  const [firstCents, secondCents] = splitInTwo(totalCents);
  const canSplit = Boolean(offersTwo && first && !secondTooEarly && firstCents > 0 && secondCents > 0);
  const count = canSplit && wanted === 2 ? 2 : 1;
  let payments = [];
  if (first) {
    payments = count === 2
      ? [{ cents: firstCents, date: first.date }, { cents: secondCents, date: second.date }]
      : [{ cents: totalCents, date: first.date }];
  }
  return { offersTwo, canSplit, secondTooEarly, count, payments };
}

const amount = (cents) => (cents % 100 === 0 ? euroRound(cents / 100) : euro(cents / 100));
const quoted = (name) => `«\u00a0${name}\u00a0»`;

// La phrase du bloc Règlement, une fois le moyen choisi et un produit commandé.
export function paymentSentence(method, plan, payee) {
  const [first, second] = plan.payments;
  if (!method || !first) {
    return `Règlement en ${plan.offersTwo ? '1 ou 2 fois' : '1 fois'}, par chèque ou par virement.`;
  }
  if (method === 'CHEQUE') {
    return second
      ? `2 chèques à l’ordre de ${quoted(payee)}\u00a0: ${amount(first.cents)}, encaissé à votre première livraison, le ${dayMonth(first.date)}, puis ${amount(second.cents)}, encaissé le ${dayMonth(second.date)}.`
      : `1 chèque de ${amount(first.cents)} à l’ordre de ${quoted(payee)}, encaissé à votre première livraison, le ${dayMonth(first.date)}.`;
  }
  return second
    ? `2 virements sur le compte de ${quoted(payee)}\u00a0: ${amount(first.cents)}, attendu pour votre première livraison, le ${dayMonth(first.date)}, puis ${amount(second.cents)}, attendu pour le ${dayMonth(second.date)}.`
    : `1 virement de ${amount(first.cents)} sur le compte de ${quoted(payee)}, attendu pour votre première livraison, le ${dayMonth(first.date)}.`;
}

export const quantitiesFromOrder = (order) => Object.fromEntries(
  order.lines.map((line) => [cellKey(line.productId, line.dateId), String(line.quantity)])
);

// « 2 juin », « 1er sept. » : l'étiquette d'une case, la date longue est au récapitulatif.
export function shortDay(value) {
  const date = toDate(value);
  if (!date) return '—';
  const day = date.getDate();
  return `${day === 1 ? '1er' : day} ${MONTHS_SHORT[date.getMonth()]}`;
}

/* Ce que la page montre, d'après la commande qui compte servie avec le contrat.
   Une commande vivante passe avant tout le reste : la personne doit la voir,
   saison fermée comprise, même si elle ne pourrait plus en envoyer une. */
export function orderPageState({ season, contract, emailVerified }) {
  const order = contract?.myOrder ?? null;
  if (order && LIVE.includes(order.status)) return { state: order.status, order };
  if (!season) return { state: 'CLOSED' };
  if (contract?.contactRequired) return { state: 'CONTACT' };
  if (!emailVerified) return { state: 'UNVERIFIED' };
  if (!season.dates.length) return { state: 'NO_DATES' };
  return { state: 'FORM', ...(order?.status === 'REJECTED' && { rejected: order }) };
}

/* Lignes d'une commande regroupées par livraison, dans l'ordre reçu (le serveur
   les range par date), avec le total de chaque livraison. */
export function linesByDate(lines) {
  const deliveries = [];
  for (const line of lines) {
    const time = toDate(line.date).getTime();
    let delivery = deliveries.find((item) => item.time === time);
    if (!delivery) {
      delivery = { time, date: line.date, lines: [], totalCents: 0 };
      deliveries.push(delivery);
    }
    delivery.lines.push(line);
    delivery.totalCents += line.quantity * line.unitPriceCents;
  }
  return deliveries.map(({ date, lines: dateLines, totalCents }) => ({ date, lines: dateLines, totalCents }));
}
