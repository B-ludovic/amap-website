import { DAYS_LONG, dayMonthYear, dayMonthYearLong, euro, plural, toDate } from './format';

export const SEASON_STATUS = {
  DRAFT: { label: 'Brouillon', tone: '' },
  OPEN: { label: 'Ouverte', tone: 'admin-badge-green' },
  CLOSED: { label: 'Fermée', tone: 'admin-badge-ink' },
};

/* « 3,50 », « 3.5 » ou « 3 » → 350 centimes, sans passer par un flottant :
   3,50 × 100 vaut 350,00000000000006. Vide ou illisible → null. */
export function parseEuros(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,6})(?:[.,](\d{1,2}))?$/);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

// 350 → « 3,50 », pour remplir le champ.
export const centsToField = (cents) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;

export const euroCents = (cents) => euro(cents / 100);

export const count = (n, singular, pluralForm) => `${n} ${plural(n, singular, pluralForm)}`;

// « Mercredi 1er septembre 2027 »
export const deliveryDay = (value) => {
  const day = DAYS_LONG[toDate(value).getDay()];
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${dayMonthYearLong(value)}`;
};

/* Familles dans l'ordre de leur premier produit, produits dans l'ordre reçu
   (rang croissant). Un produit sans famille forme la sienne. */
export function groupByFamily(products) {
  const groups = [];
  for (const product of products) {
    const last = groups.at(-1);
    const group = groups.find((item) => item.family === product.family && (product.family !== null || item === last));
    if (group) group.products.push(product);
    else groups.push({ family: product.family, products: [product] });
  }
  return groups;
}

/* Nouvel ordre complet après avoir monté (-1) ou descendu (+1) un produit dans
   sa famille ; null s'il est déjà au bord. L'ordre rendu suit l'affichage. */
export function moveWithinFamily(products, productId, direction) {
  const groups = groupByFamily(products);
  const group = groups.find((item) => item.products.some((product) => product.id === productId));
  if (!group) return null;

  const index = group.products.findIndex((product) => product.id === productId);
  const target = index + direction;
  if (target < 0 || target >= group.products.length) return null;

  const moved = [...group.products];
  [moved[index], moved[target]] = [moved[target], moved[index]];

  return groups.flatMap((item) => (item === group ? moved : item.products)).map((product) => product.id);
}

// COMMANDES D'UNE SAISON (équipe)

export const ORDER_STATUS = {
  PENDING: { label: 'En attente', tone: 'admin-badge-amber' },
  ACCEPTED: { label: 'Validée', tone: 'admin-badge-green' },
  REJECTED: { label: 'Refusée', tone: 'admin-badge-red' },
  WITHDRAWN: { label: 'Retirée', tone: '' },
  CANCELLED: { label: 'Annulée', tone: '' },
  REOPENED: { label: 'En correction', tone: 'admin-badge-amber' },
};

// Un contrat validé, payé ou non d'après le pointage de ses règlements, déduit par le serveur.
const PAYMENT_PROGRESS = {
  paid: { label: 'Payée', tone: 'admin-badge-green', inline: 'payée' },
  waiting: { label: 'En attente de paiement', tone: 'admin-badge-amber', inline: 'en attente de paiement' },
};

export const orderPayment = (order) => (order.status === 'ACCEPTED' ? PAYMENT_PROGRESS[order.paid ? 'paid' : 'waiting'] : null);

// « Validée le 13 déc. 2026, en attente de paiement » : le fait « Statut » de la fiche.
export function orderStatusLine(order) {
  const { label } = ORDER_STATUS[order.status] ?? { label: order.status };
  const payment = orderPayment(order);
  const at = { CANCELLED: order.cancelledAt, REOPENED: order.reopenedAt }[order.status] ?? order.processedAt;
  const on = order.status === 'REOPENED' ? 'depuis le' : 'le';
  return `${label}${at ? ` ${on} ${dayMonthYear(at)}` : ''}${payment ? `, ${payment.inline}` : ''}`;
}

export const ORDER_FILTERS = [
  { key: 'PENDING', label: 'En attente' },
  { key: 'ACCEPTED', label: 'Validées' },
  { key: 'REOPENED', label: 'En correction' },
  { key: 'CANCELLED', label: 'Annulées' },
  { key: 'REJECTED', label: 'Refusées' },
  { key: 'WITHDRAWN', label: 'Retirées' },
  { key: 'ALL', label: 'Toutes' },
];

export const filterOrders = (orders, key) => (key === 'ALL' ? orders : orders.filter((order) => order.status === key));

// Une commande d'avant la signature, en attente, reste le seul travail de décision ; sinon le pointage.
export const defaultOrderFilter = (counts) => (counts.PENDING ? 'PENDING' : 'ACCEPTED');

export function orderCounts(orders) {
  const counts = Object.fromEntries(ORDER_FILTERS.map(({ key }) => [key, 0]));
  for (const order of orders) {
    counts.ALL += 1;
    if (order.status in counts) counts[order.status] += 1;
  }
  return counts;
}

/* Le récapitulatif en bons de livraison : pour chaque date, les produits commandés
   dans l'ordre de la saison, avec leur quantité et leur montant. */
export function deliverySheets({ dates, products }) {
  return dates.map((date) => ({
    ...date,
    lines: products
      .filter((product) => product.cells[date.id])
      .map((product) => ({ id: product.id, family: product.family, label: product.label, ...product.cells[date.id] })),
  }));
}
