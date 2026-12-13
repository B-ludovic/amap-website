// Les demandes d'un autre contrat, vues par l'équipe.

const STATUS = {
  PENDING: { label: 'En attente', tone: 'admin-badge-amber' },
  IN_PROGRESS: { label: 'À l’étude', tone: 'admin-badge-brown' },
  APPROVED: { label: 'Acceptée', tone: 'admin-badge-green' },
  REJECTED: { label: 'Refusée', tone: '' },
};
const EXPIRED = { label: 'Accord échu', tone: '' };

export const FILTERS = [
  { key: 'ALL', label: 'Toutes' },
  { key: 'PENDING', label: 'En attente' },
  { key: 'IN_PROGRESS', label: 'À l’étude' },
  { key: 'APPROVED', label: 'Acceptées' },
  { key: 'REJECTED', label: 'Refusées' },
];

export const DECIDED = ['APPROVED', 'REJECTED'];
export const REQUESTS_CHANGED = 'extra-requests-changed';

// Un accord vaut pour une saison : il tombe à sa fermeture.
export const statusOf = (request) => (
  request.status === 'APPROVED' && request.season?.status === 'CLOSED'
    ? EXPIRED
    : STATUS[request.status] ?? { label: request.status, tone: '' }
);

export function accordFor(season) {
  if (!season) return 'la prochaine saison à ouvrir';
  if (season.status === 'CLOSED') return `${season.label}, saison close : l’accord est échu`;
  return season.label;
}

const nameOf = (request) => `${request.firstName} ${request.lastName}`;

export const confirmations = (request) => ({
  APPROVED: {
    title: 'Accepter cette demande ?',
    message: `${nameOf(request)} pourra remplir son contrat pour la saison ouverte, ou pour la prochaine à ouvrir, et pour celle-là seulement. Un email le lui annonce. La décision ne se change plus.`,
  },
  REJECTED: {
    title: 'Refuser cette demande ?',
    message: `Un email l’annonce à ${nameOf(request)}, sans motif ; une nouvelle demande reste possible. La décision ne se change plus.`,
  },
});
