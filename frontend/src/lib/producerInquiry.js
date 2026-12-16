/* Plafonds en mots de la candidature « Devenir producteur », recopiés de
   PRODUCER_INQUIRY_WORDS (backend/src/utils/validation.schemas.js), avec les
   mêmes messages. Un test confronte cette copie au vrai schéma. */

import { countWords } from './recipeForm';

export const PRODUCER_INQUIRY_WORDS = {
  farmName: 10,
  address: 15,
  city: 6,
  products: 120,
  certifications: 40,
  message: 250,
  availability: 40,
};

const LIBELLES = {
  farmName: "Nom de l'exploitation",
  address: 'Adresse',
  city: 'Ville',
  products: 'Produits',
  certifications: 'Certifications',
  message: 'Message',
  availability: 'Disponibilités',
};

export const wordLimitError = (name, value) => {
  const plafond = PRODUCER_INQUIRY_WORDS[name];
  return countWords(value) > plafond ? `${LIBELLES[name]} : ${plafond} mots maximum` : null;
};

export const wordCounter = (name, value) => {
  const count = countWords(value);
  const plafond = PRODUCER_INQUIRY_WORDS[name];
  return { text: `${count} / ${plafond} mots`, over: count > plafond };
};
