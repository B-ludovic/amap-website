import { dayMonthYearLong } from './format';
import { euroCents } from './extraContractSeasons';
import { memberPayments, paymentTerms } from './extraContractOrder';

const SOON = 'Bientôt disponible';
const OPEN = 'Commandes ouvertes';

export const orderPage = (slug) => `/compte/contrats/${slug}`;

const mailto = (email, subject) => `mailto:${email}?subject=${encodeURIComponent(subject)}`;

export const CONTACT_PHRASE = 'Pour ce contrat, l’équipe fait le point avec vous : écrivez-nous.';
export const SUPPORT_NOTE = 'Vous êtes accompagné·e par le Secours Catholique ? Ne passez pas par ces boutons : écrivez-nous, l’équipe fait le point avec vous.';
export const LOAD_ERROR = 'Les autres contrats n’ont pas pu être chargés. Réessayez dans un instant.';
export const APPROVED_NOTE = 'Demande acceptée.';
export const APPROVED_WAITING = 'Demande acceptée : le bouton « Remplir mon contrat » apparaîtra à l’ouverture de la saison.';
export const REJECTED_REQUEST = 'Votre demande n’a pas été retenue. Vous pouvez en faire une nouvelle.';
export const IN_PROGRESS_NOTE = 'Demande à l’étude.';
export const REQUEST_NEEDED = 'Ce contrat se remplit une fois votre demande acceptée par l’équipe : faites-la depuis votre compte.';
export const REQUEST_WAITING = 'Votre demande attend la réponse de l’équipe : ce formulaire s’ouvre dès qu’elle l’accepte.';
export const WAITING_LABEL = { PENDING: 'Demande en attente', IN_PROGRESS: 'Demande à l’étude' };

const LIVE = ['PENDING', 'ACCEPTED'];

// Le serveur déduit « payé » du pointage des règlements ; la carte et la page du contrat le disent pareil.
export const acceptedState = (order) => (order.paid
  ? { availability: 'Contrat payé', standing: 'est validé et payé', terms: 'réglé' }
  : { availability: 'Contrat validé, en attente de paiement', standing: 'est validé, en attente de paiement', terms: 'à régler' });

function orderSummary(order) {
  const total = euroCents(order.totalCents);
  if (order.status === 'ACCEPTED') {
    return `Contrat n° ${order.number} · ${total} · ${paymentTerms(order, order.season.chequePayee)}`;
  }
  return `Commande du ${dayMonthYearLong(order.createdAt)} · ${total} · attend l’équipe`;
}

// Le producteur tel que son contrat le nomme.
export const producerLines = ({ name, address, postalCode, city, email }) =>
  [name, address, [postalCode, city].filter(Boolean).join(' '), email].filter(Boolean);

export const cancelledNote = (order) => `Votre contrat n° ${order.number} a été annulé.`;

export const rejectedNote = (order) => `Votre commande du ${dayMonthYearLong(order.createdAt)} n’a pas été retenue.`;

export const REOPENED_AVAILABILITY = 'Contrat à corriger';
export const reopenedCardNote = (order) => `Votre contrat n° ${order.number} vous est renvoyé en correction : modifiez-le, puis signez-le à nouveau.`;
export const reopenedPageNote = (order) => `Votre contrat n° ${order.number} vous est renvoyé en correction : vos quantités sont reprises. Modifiez-les, relisez votre contrat, puis signez-le à nouveau ; il garde son numéro et prend les prix du jour.`;

// Une saison ouverte se nomme à la suite de sa disponibilité.
const withSeason = (season, ...parts) => [season?.label, ...parts].filter(Boolean).join(' · ') || null;

function itemView({ slug, label, contactRequired, myRequest, season, myOrder }, contactEmail) {
  const view = { slug, label, availability: SOON };

  // Une commande vivante passe avant tout, comme sur la page du contrat.
  if (myOrder && LIVE.includes(myOrder.status)) {
    const accepted = myOrder.status === 'ACCEPTED';
    const payments = accepted ? memberPayments(myOrder) : null;
    return {
      ...view,
      availability: accepted ? acceptedState(myOrder).availability : 'Commande envoyée',
      action: myOrder.status,
      text: myOrder.season.label,
      order: { summary: orderSummary(myOrder), lines: myOrder.lines, ...(payments && { payments }) },
      ...(accepted ? { contract: { id: myOrder.id, number: myOrder.number } } : { href: orderPage(slug) }),
    };
  }
  if (contactRequired) {
    return {
      ...view,
      action: 'CONTACT',
      text: CONTACT_PHRASE,
      mailto: mailto(contactEmail, label),
    };
  }

  const availability = season ? OPEN : SOON;
  const status = myRequest?.status;

  // Le serveur ne renvoie qu'un accord valable : celui de la saison ouverte, ou de la prochaine.
  if (status === 'APPROVED') {
    if (!season) return { ...view, action: 'APPROVED', text: APPROVED_WAITING };
    if (myOrder?.status === 'REOPENED') {
      return {
        ...view,
        availability: REOPENED_AVAILABILITY,
        action: 'REOPENED',
        text: withSeason(season, reopenedCardNote(myOrder)),
        href: orderPage(slug),
      };
    }
    return {
      ...view,
      availability,
      action: 'ORDER',
      text: withSeason(season, APPROVED_NOTE),
      href: orderPage(slug),
      ...(myOrder?.status === 'REJECTED' && { rejected: rejectedNote(myOrder) }),
    };
  }
  if (WAITING_LABEL[status]) {
    const note = status === 'PENDING' ? `Demande envoyée le ${dayMonthYearLong(myRequest.createdAt)}.` : IN_PROGRESS_NOTE;
    return { ...view, availability, action: 'WAITING', waiting: WAITING_LABEL[status], text: withSeason(season, note) };
  }
  // Un contrat annulé fait tomber l'accord de sa saison : la carte le dit à la place du refus.
  const refusal = myOrder?.status === 'CANCELLED'
    ? `${cancelledNote(myOrder)} Vous pouvez faire une nouvelle demande.`
    : REJECTED_REQUEST;
  return {
    ...view,
    availability,
    action: 'INTEREST',
    text: withSeason(season, status === 'REJECTED' && refusal),
  };
}

/* Le serveur a tout décidé, la carte traduit. La phrase qui nomme le partenaire
   ne s'affiche ni à une personne reconnue, ni quand on ne sait pas si elle l'est. */
export function extraContractsView(contracts, contactEmail) {
  if (!contracts) return { failed: true, message: LOAD_ERROR, items: [], support: null };

  const items = contracts.map((contract) => itemView(contract, contactEmail));
  const recognized = items.some((item) => item.action === 'CONTACT');

  const support = recognized ? null : { text: SUPPORT_NOTE, mailto: mailto(contactEmail, 'Autres contrats') };

  return { failed: false, message: null, items, support };
}
