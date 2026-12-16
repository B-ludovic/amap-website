/* La page « Devenir producteur » recopie les plafonds en mots du serveur pour
   prévenir avant l'envoi : la copie est confrontée ici au vrai schéma. */

import { describe, it, expect } from 'vitest';
import { PRODUCER_INQUIRY_WORDS as SERVEUR, ProducerInquirySchema } from '../../../backend/src/utils/validation.schemas.js';
import { PRODUCER_INQUIRY_WORDS, wordCounter, wordLimitError } from '../../src/lib/producerInquiry.js';

const mots = (n, separateur = ' ') => Array.from({ length: n }, () => 'mot').join(separateur);

const candidature = {
  firstName: 'Nadia',
  lastName: 'Benali',
  email: 'nadia@example.net',
  phone: '06 12 34 56 78',
  farmName: 'Ferme des trois chênes',
  address: '4 chemin des Prés',
  city: 'Milly-la-Forêt',
  postalCode: '91490',
  products: 'Légumes de saison, œufs',
};

const refusDuServeur = (champ, valeur) => {
  const resultat = ProducerInquirySchema.safeParse({ ...candidature, [champ]: valeur });
  return resultat.success ? null : resultat.error.issues[0].message;
};

describe('Les plafonds de la page', () => {
  it('sont ceux du serveur, champ pour champ', () => {
    expect(PRODUCER_INQUIRY_WORDS).toEqual(SERVEUR);
  });

  it.each(Object.entries(SERVEUR))('%s : même verdict et même message que le serveur, au plafond et au-delà', (champ, plafond) => {
    expect(wordLimitError(champ, mots(plafond))).toBeNull();
    expect(refusDuServeur(champ, mots(plafond))).toBeNull();

    const message = wordLimitError(champ, mots(plafond + 1));
    expect(message).toMatch(/mots maximum$/);
    expect(message).toBe(refusDuServeur(champ, mots(plafond + 1)));
  });

  it('ne comptent ni les espaces répétés ni les retours à la ligne', () => {
    expect(wordLimitError('products', `  ${mots(120, ' \n\n  ')}  `)).toBeNull();
  });
});

describe('Le compteur', () => {
  it('affiche le compte sur le plafond', () => {
    expect(wordCounter('products', '')).toEqual({ text: '0 / 120 mots', over: false });
    expect(wordCounter('message', mots(250))).toEqual({ text: '250 / 250 mots', over: false });
  });

  it('passe en dépassement au mot de trop', () => {
    expect(wordCounter('message', mots(251))).toEqual({ text: '251 / 250 mots', over: true });
  });
});
