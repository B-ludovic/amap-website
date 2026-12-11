import { dayMonthYearLong } from './format';
import { euroCents } from './extraContractSeasons';
import { memberPayments, paymentTerms } from './extraContractOrder';

const SOON = 'Bientôt disponible';

export const orderPage = (slug) => `/compte/contrats/${slug}`;

const mailto = (email, subject) => `mailto:${email}?subject=${encodeURIComponent(subject)}`;

export const CONTACT_PHRASE = 'Pour ce contrat, l’équipe fait le point avec vous : écrivez-nous.';
export const SUPPORT_NOTE = 'Vous êtes accompagné·e par le Secours Catholique ? Ne passez pas par ces boutons : écrivez-nous, l’équipe fait le point avec vous.';
export const LOAD_ERROR = 'Les autres contrats n’ont pas pu être chargés. Réessayez dans un instant.';
export const ARCHIVED_NOTE = 'L’équipe a clos le suivi de votre intérêt. Vous pouvez le redire à tout moment.';

const LIVE = ['PENDING', 'ACCEPTED'];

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

export const rejectedNote = (order) => `Votre commande du ${dayMonthYearLong(order.createdAt)} n’a pas été retenue.`;

function itemView({ slug, label, contactRequired, myRequest, season, myOrder }, contactEmail) {
  const view = { slug, label, availability: SOON };

  // Une commande vivante passe avant tout, comme sur la page du contrat.
  if (myOrder && LIVE.includes(myOrder.status)) {
    const accepted = myOrder.status === 'ACCEPTED';
    const payments = accepted ? memberPayments(myOrder) : null;
    return {
      ...view,
      availability: accepted ? 'Contrat accepté' : 'Commande envoyée',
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
  if (season) {
    return {
      ...view,
      availability: 'Commandes ouvertes',
      action: 'ORDER',
      text: season.label,
      href: orderPage(slug),
      ...(myOrder?.status === 'REJECTED' && { rejected: rejectedNote(myOrder) }),
    };
  }
  if (myRequest?.status === 'ARCHIVED') {
    return { ...view, action: 'INTEREST', text: ARCHIVED_NOTE };
  }
  if (myRequest) {
    return { ...view, action: 'WITHDRAW', text: `Intérêt enregistré le ${dayMonthYearLong(myRequest.createdAt)}.` };
  }
  return { ...view, action: 'INTEREST', text: null };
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
