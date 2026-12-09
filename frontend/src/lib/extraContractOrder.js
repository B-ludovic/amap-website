import { MONTHS_SHORT, toDate } from './format';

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
