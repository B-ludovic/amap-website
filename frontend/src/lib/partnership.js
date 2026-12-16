/* Le témoignage de la ferme principale : « Notre partenaire, quatre ans plus tard »
   et « partenaire depuis 4 ans », tirés du nombre d'années de partenariat. */

import { spellNumberLower } from '../constants/numberWords';
import { plural } from './format';

export function partnershipText(years) {
  const unit = plural(years, 'an', 'ans');
  return {
    eyebrow: `Notre partenaire, ${spellNumberLower(years) ?? years} ${unit} plus tard`,
    since: `partenaire depuis ${years} ${unit}`,
  };
}

// La photo de la fiche de la ferme principale ; à défaut, l'illustration d'origine.
const ILLUSTRATION = { src: '/images/ferme-maraichage.webp', alt: 'Maraîchage de plein champ' };

export function partnerPhoto(producers) {
  const main = producers.find((producer) => producer.isMainPartner);
  return main?.image ? { src: main.image, alt: main.name } : ILLUSTRATION;
}
