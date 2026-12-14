/* Trésorerie : les règlements légumes et ceux des contrats annexes dans une même
   liste, chacun avec les libellés d'état de sa fiche. Montants en euros. */

import { MONTHS, dayMonth } from './format';
import { isTransfer, paymentStatus } from './payments';
import { paymentState } from './extraContractOrder';

// « Tous », les légumes, puis chaque contrat annexe présent dans les règlements.
export function contractOptions(rows) {
  const annexes = new Map();
  for (const row of rows) {
    if (row.contract !== 'LEGUMES' && !annexes.has(row.contract)) {
      annexes.set(row.contract, { value: row.contract, label: row.contractLabel });
    }
  }
  return [{ value: 'ALL', label: 'Tous les contrats' }, { value: 'LEGUMES', label: 'Légumes' }, ...annexes.values()];
}

const vegetableRow = (cheque) => ({
  ...cheque,
  contract: 'LEGUMES',
  ref: cheque.subscriptionNumber,
  href: '/admin/abonnements',
});

const extraRow = (payment) => ({
  id: payment.id,
  contract: payment.season.contract.slug,
  contractLabel: payment.season.contract.label,
  member: payment.member,
  ref: payment.orderNumber,
  orderStatus: payment.orderStatus,
  href: `/admin/contrats/saisons/${payment.season.id}/commandes`,
  season: payment.season,
  amount: payment.amountCents / 100,
  method: payment.method,
  status: payment.status,
  dueDate: payment.dueDate,
  atDelivery: payment.atDelivery,
  checkNumber: payment.checkNumber,
});

// Par échéance ; à échéance égale, les légumes d'abord, dans l'ordre reçu.
export const treasuryRows = (cheques, payments) => [...cheques.map(vegetableRow), ...payments.map(extraRow)]
  .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

export const rowState = (row) => (row.contract === 'LEGUMES' ? paymentStatus(row) : paymentState(row.method, row.status));

// « Chèque n° 1234567 », « Virement » ; un contrat annexe ajoute son échéance au jour près.
export function paymentLabel(row) {
  const kind = isTransfer(row) ? 'Virement' : `Chèque${row.checkNumber ? ` n° ${row.checkNumber}` : ''}`;
  if (row.contract === 'LEGUMES') return kind;
  return `${kind} · ${row.atDelivery ? 'livraison du ' : ''}${dayMonth(row.dueDate)}`;
}

const chequeEnMain = (row) => !isTransfer(row) && row.status === 'RECEIVED';

/* « À traiter » ouvre la page : les chèques encore à remettre, les rejets et
   les virements manquants. Les autres restent consultables sans encombrer. */
export const STATE_FILTERS = [
  { value: 'TODO', label: 'À traiter', match: (row) => chequeEnMain(row) || row.status === 'FAILED' },
  { value: 'CHEQUE_EXPECTED', label: 'Chèques attendus', match: (row) => !isTransfer(row) && row.status === 'EXPECTED' },
  { value: 'RECEIVED', label: 'Chèques en main', match: chequeEnMain },
  { value: 'REMITTED', label: 'Chèques remis à la ferme', match: (row) => row.status === 'REMITTED' },
  { value: 'EXPECTED', label: 'Virements attendus', match: (row) => isTransfer(row) && row.status === 'EXPECTED' },
  { value: 'TRANSFER_RECEIVED', label: 'Virements reçus', match: (row) => isTransfer(row) && row.status === 'RECEIVED' },
  { value: 'FAILED', label: 'Rejetés ou manquants', match: (row) => row.status === 'FAILED' },
  { value: 'RETURNED', label: 'Rendus ou annulés', match: (row) => ['RETURNED', 'CANCELLED'].includes(row.status) },
  { value: 'ALL', label: 'Tous', match: () => true },
];

export const inContract = (rows, contract) => (contract === 'ALL' ? rows : rows.filter((row) => row.contract === contract));

export function filterRows(rows, state, search) {
  const test = STATE_FILTERS.find((filter) => filter.value === state)?.match ?? (() => true);
  const terme = search.trim().toLowerCase();
  return rows.filter((row) => test(row) && (!terme
    || row.member.toLowerCase().includes(terme)
    || (row.ref ?? '').toLowerCase().includes(terme)
    || (row.checkNumber ?? '').toLowerCase().includes(terme)));
}

export const totalOf = (rows) => rows.reduce((somme, row) => somme + row.amount, 0);

// Nombre et montant par moyen et par état, sur les lignes reçues : les tuiles ne contredisent jamais la liste.
export function totals(rows) {
  const summary = { CHEQUE: {}, TRANSFER: {} };
  for (const row of rows) {
    const method = isTransfer(row) ? 'TRANSFER' : 'CHEQUE';
    const seau = summary[method][row.status] ?? (summary[method][row.status] = { count: 0, amount: 0 });
    seau.count += 1;
    seau.amount += row.amount;
  }
  return summary;
}

// Un groupe par mois d'échéance : le mois d'encaissement d'un chèque légumes.
export function byMonth(rows) {
  const groupes = new Map();
  for (const row of rows) {
    const date = new Date(row.dueDate);
    const cle = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    if (!groupes.has(cle)) groupes.set(cle, { cle, label: `${MONTHS[date.getMonth()]} ${date.getFullYear()}`, rows: [] });
    groupes.get(cle).rows.push(row);
  }
  return [...groupes.values()];
}

/* Les chèques en main d'un contrat annexe, saison par saison : ils partent ensemble pour la même ferme.
   Celui d'un contrat annulé attend la décision de l'équipe, comme côté serveur. */
export function seasonsToRemit(rows) {
  const saisons = new Map();
  for (const row of rows) {
    if (row.contract === 'LEGUMES' || !chequeEnMain(row) || row.orderStatus !== 'ACCEPTED') continue;
    if (!saisons.has(row.season.id)) saisons.set(row.season.id, { season: row.season, count: 0, amount: 0 });
    const saison = saisons.get(row.season.id);
    saison.count += 1;
    saison.amount += row.amount;
  }
  return [...saisons.values()];
}
