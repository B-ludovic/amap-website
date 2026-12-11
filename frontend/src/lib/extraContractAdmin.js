/* Écran « Contrats » de l'équipe : la page des adhérents tirée du nom à la
   création, et ce que les commandes figent, dit à côté du champ. */

import { SITE_URL } from '../constants/structuredData';

// « Contrat produits laitiers » → « produits-laitiers » : sans le mot contrat, sans accent.
export function proposeSlug(label) {
  return label
    .replace(/^\s*contrat\s+/i, '')
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

export const contractPage = (slug) => `${SITE_URL.replace(/^https?:\/\//, '')}/compte/contrats/${slug}`;

export const LOCK_HINTS = {
  producer: 'Des commandes existent : la ferme ne change plus. Pour une autre ferme, créez un nouveau contrat.',
  productLabel: 'Une commande est acceptée : le type de produits imprimé ne change plus.',
  numberPrefix: 'Des contrats portent ce préfixe : il ne change plus.',
};

export const visibility = (isVisible) => (isVisible
  ? { label: 'Montré aux adhérents', tone: 'admin-badge-green' }
  : { label: 'Éteint', tone: '' });
