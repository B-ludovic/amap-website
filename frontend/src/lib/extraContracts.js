import { dayMonthYearLong } from './format';

const AVAILABILITY = { SOON: 'Bientôt disponible' };

// Les contrats qui ont leur formulaire ; les œufs attendent le leur.
export const ORDER_PAGES = { GROCERY: '/compte/contrat-epicerie' };

const mailto = (email, subject) => `mailto:${email}?subject=${encodeURIComponent(subject)}`;

export const CONTACT_PHRASE = 'Pour ce contrat, l’équipe fait le point avec vous : écrivez-nous.';
export const SUPPORT_NOTE = 'Vous êtes accompagné·e par le Secours Catholique ? Ne passez pas par ces boutons : écrivez-nous, l’équipe fait le point avec vous.';
export const LOAD_ERROR = 'Les contrats œufs et épicerie n’ont pas pu être chargés. Réessayez dans un instant.';
export const ARCHIVED_NOTE = 'L’équipe a clos le suivi de votre intérêt. Vous pouvez le redire à tout moment.';

function itemView({ kind, label, status, contactRequired, myRequest, season }, contactEmail) {
  const view = { kind, label, availability: AVAILABILITY[status] ?? status };

  if (contactRequired) {
    return {
      ...view,
      action: 'CONTACT',
      text: CONTACT_PHRASE,
      mailto: mailto(contactEmail, label),
    };
  }
  if (season && ORDER_PAGES[kind]) {
    return { ...view, availability: 'Commandes ouvertes', action: 'ORDER', text: season.label, href: ORDER_PAGES[kind] };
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

  const support = recognized ? null : { text: SUPPORT_NOTE, mailto: mailto(contactEmail, 'Contrats œufs et épicerie') };

  return { failed: false, message: null, items, support };
}
