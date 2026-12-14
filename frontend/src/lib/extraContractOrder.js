import { MONTHS_SHORT, dayMonth, dayMonthYearLong, euro, euroRound, inputDate, plural, toDate } from './format';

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

// Jours « AAAA-MM-JJ », même règle que le serveur : même quantième, ramené au dernier jour du mois.
export function addMonths(day, months) {
  const [year, month, date] = day.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDate = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const pad = (value) => String(value).padStart(2, '0');
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(date, lastDate))}`;
}

// Commande d'avant la signature : l'équipe fixe le 2e règlement 1 à 2 mois après la première livraison, bornes comprises.
export const secondPaymentWindow = (firstDeliveryDay) => ({
  from: addMonths(firstDeliveryDay, 1),
  to: addMonths(firstDeliveryDay, 2),
});

// Jour de la première livraison d'une commande servie par l'API, lignes rangées par date.
export const firstDeliveryDay = (order) => inputDate(order.lines[0]?.date);

export function inSecondPaymentWindow(firstDay, day) {
  const { from, to } = secondPaymentWindow(firstDay);
  return Boolean(day) && day >= from && day <= to;
}

const localDay = (day) => {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
};

// Aide du champ « Date du 2e règlement » ; l'année de la 1re borne seulement si elle diffère.
export function secondPaymentHint(firstDay) {
  const { from, to } = secondPaymentWindow(firstDay);
  const start = from.slice(0, 4) === to.slice(0, 4) ? dayMonth(localDay(from)) : dayMonthYearLong(localDay(from));
  return `Entre le ${start} et le ${dayMonthYearLong(localDay(to))}\u00a0: 1 à 2 mois après la première livraison de l’adhérent, le ${dayMonthYearLong(localDay(firstDay))}.`;
}

/* Règlement de la commande saisie : le 1er tombe à la première livraison
   commandée ; le 2e, si chaque part vaut quelque chose, un mois plus tard, même
   quantième, comme le pose le serveur à la signature. */
export function paymentPlan(season, quantities, wanted) {
  const totalCents = cellsTotal(season.products, season.dates, quantities).cents;
  const first = season.dates.find((date) => cellsTotal(season.products, [date], quantities).cents > 0) ?? null;
  const offersTwo = season.maxPaymentCount >= 2;
  const [firstCents, secondCents] = splitInTwo(totalCents);
  const canSplit = Boolean(offersTwo && first && firstCents > 0 && secondCents > 0);
  const count = canSplit && wanted === 2 ? 2 : 1;
  let payments = [];
  if (first) {
    payments = count === 2
      ? [{ cents: firstCents, date: first.date }, { cents: secondCents, date: localDay(addMonths(inputDate(first.date), 1)) }]
      : [{ cents: totalCents, date: first.date }];
  }
  return { offersTwo, canSplit, count, payments };
}

const amount = (cents) => (cents % 100 === 0 ? euroRound(cents / 100) : euro(cents / 100));
const quoted = (name) => `«\u00a0${name}\u00a0»`;

// La phrase du bloc Règlement, une fois le moyen choisi et un produit commandé.
export function paymentSentence(method, plan, payee) {
  const [first, second] = plan.payments;
  if (!method || !first) {
    return `Règlement en ${plan.offersTwo ? '1 ou 2 fois' : '1 fois'}, par chèque.`;
  }
  if (method === 'CHEQUE') {
    return second
      ? `2 chèques à l’ordre de ${quoted(payee)}\u00a0: ${amount(first.cents)}, encaissé à votre première livraison, le ${dayMonth(first.date)}, puis ${amount(second.cents)}, encaissé le ${dayMonth(second.date)}.`
      : `1 chèque de ${amount(first.cents)} à l’ordre de ${quoted(payee)}, encaissé à votre première livraison, le ${dayMonth(first.date)}.`;
  }
  return second
    ? `2 virements sur le compte de ${quoted(payee)}\u00a0: ${amount(first.cents)}, attendu pour votre première livraison, le ${dayMonth(first.date)}, puis ${amount(second.cents)}, attendu le ${dayMonth(second.date)}.`
    : `1 virement de ${amount(first.cents)} sur le compte de ${quoted(payee)}, attendu pour votre première livraison, le ${dayMonth(first.date)}.`;
}

// « 2 chèques à l’ordre de « … » », « 1 virement sur le compte de « … » ».
export function paymentTerms({ paymentCount, paymentMethod }, payee) {
  const transfer = paymentMethod === 'TRANSFER';
  const word = plural(paymentCount, transfer ? 'virement' : 'chèque', transfer ? 'virements' : 'chèques');
  return `${paymentCount} ${word} ${transfer ? 'sur le compte de' : 'à l’ordre de'} « ${payee} »`;
}

/* Les règlements d'une commande acceptée, dits à l'adhérent : la phrase des
   légumes de /compte, au jour près. */
const MEMBER_PHRASE = {
  CHEQUE: {
    EXPECTED: (date) => `à remettre à votre première livraison, encaissement le ${date}`,
    RECEIVED: (date) => `encaissement par la ferme le ${date}`,
    REMITTED: (date) => `remis à la ferme, encaissement le ${date}`,
    FAILED: () => 'rejeté par la banque — contactez-nous',
    RETURNED: () => 'rendu',
  },
  TRANSFER: {
    EXPECTED: (date) => `virement attendu le ${date}`,
    RECEIVED: (date) => `virement du ${date}, reçu par la ferme`,
    FAILED: () => 'virement manquant — contactez-nous',
    RETURNED: () => 'annulé',
  },
};

export function memberPayments(order) {
  if (!order?.payments?.length) return null;
  const transfer = order.paymentMethod === 'TRANSFER';
  const phrases = MEMBER_PHRASE[transfer ? 'TRANSFER' : 'CHEQUE'];
  return {
    title: transfer ? 'Vos virements' : 'Vos chèques',
    rows: order.payments.map((payment) => ({
      id: payment.id,
      amount: euro(payment.amountCents / 100),
      phrase: (phrases[payment.status] ?? (() => payment.status))(dayMonthYearLong(payment.dueDate)),
    })),
    reference: transfer ? order.number : null,
  };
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
export function orderPageState({ season, contract, emailVerified, requestRequired = false }) {
  const order = contract?.myOrder ?? null;
  if (order && LIVE.includes(order.status)) return { state: order.status, order };
  // Saison ouverte que le serveur refuse : pas d'accord de l'équipe pour elle.
  if (requestRequired) {
    if (contract?.contactRequired) return { state: 'CONTACT' };
    return {
      state: 'REQUEST',
      waiting: ['PENDING', 'IN_PROGRESS'].includes(contract?.myRequest?.status),
      ...(order?.status === 'CANCELLED' && { cancelled: order }),
    };
  }
  if (!season) return { state: 'CLOSED' };
  if (contract?.contactRequired) return { state: 'CONTACT' };
  if (!emailVerified) return { state: 'UNVERIFIED' };
  if (!season.dates.length) return { state: 'NO_DATES' };
  return {
    state: 'FORM',
    ...(order?.status === 'REJECTED' && { rejected: order }),
    ...(order?.status === 'REOPENED' && { reopened: order }),
  };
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

/* Règlements d'une commande acceptée. Le chèque épicerie naît attendu ; un pas
   en avant se fait d'un clic, tout autre mouvement passe par « Corriger ». */
export const EXTRA_PAYMENT = {
  CHEQUE: {
    name: 'chèque',
    forward: { EXPECTED: 'RECEIVED', RECEIVED: 'REMITTED' },
    states: [
      { value: 'EXPECTED', label: 'Attendu', tone: 'admin-badge-amber', detail: 'pas encore remis par l’adhérent' },
      { value: 'RECEIVED', label: 'En main', tone: 'admin-badge-amber', detail: 'dans la pochette, pas encore remis à la ferme' },
      { value: 'REMITTED', label: 'Remis à la ferme', tone: 'admin-badge-green', detail: 'la ferme l’encaisse' },
      { value: 'FAILED', label: 'Rejeté', tone: 'admin-badge-red', detail: 'signalé par la ferme' },
      { value: 'RETURNED', label: 'Rendu', tone: '', detail: 'restitué à l’adhérent' },
      { value: 'CANCELLED', label: 'Annulé', tone: '' },
    ],
  },
  TRANSFER: {
    name: 'virement',
    forward: { EXPECTED: 'RECEIVED' },
    states: [
      { value: 'EXPECTED', label: 'Attendu', tone: 'admin-badge-amber', detail: 'la ferme ne l’a pas encore signalé' },
      { value: 'RECEIVED', label: 'Reçu', tone: 'admin-badge-green', detail: 'arrivé sur le compte de la ferme' },
      { value: 'FAILED', label: 'Manquant', tone: 'admin-badge-red', detail: 'signalé par la ferme' },
      { value: 'RETURNED', label: 'Annulé', tone: '', detail: 'plus attendu, ou remboursé par la ferme' },
      { value: 'CANCELLED', label: 'Annulé', tone: '' },
    ],
  },
};

const paymentKind = (method) => EXTRA_PAYMENT[method === 'TRANSFER' ? 'TRANSFER' : 'CHEQUE'];

export const paymentState = (method, status) => (
  paymentKind(method).states.find((state) => state.value === status) ?? { value: status, label: status, tone: '' }
);

// L'état que donne le bouton d'un clic, ou null.
export function nextPaymentState(method, status) {
  const next = paymentKind(method).forward[status];
  return next ? paymentState(method, next) : null;
}

// « Annulé » ne se pose qu'avec l'annulation du contrat : jamais une destination de correction.
export const correctionTargets = (method, status) => paymentKind(method).states
  .filter((state) => state.value !== status && state.value !== 'CANCELLED');

// « livraison du 2 juin 2027 » pour le 1er règlement, « 15 juillet 2027 » pour le 2e.
export const paymentDue = (payment) => `${payment.atDelivery ? 'livraison du ' : ''}${dayMonthYearLong(payment.dueDate)}`;

export const paymentLine = (method, payment) => `${paymentKind(method).name} · ${paymentDue(payment)}`;
