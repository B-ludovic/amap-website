/* Un numéro français entre en base sous une seule forme, « 06 61 19 17 37 »,
   quel que soit le formulaire qui l'a reçu. */

import { describe, it, expect } from 'vitest';
import { normalizePhone } from '../../src/utils/normalize.js';
import {
  RegisterSchema,
  ProducerSchema,
  UpdateProducerSchema,
  ProducerInquirySchema,
  OwnFarmSchema,
} from '../../src/utils/validation.schemas.js';
import { CGU_VERSION } from '../../src/config/cgu.js';
import { saisiesTelephone } from '../fixtures/telephones.js';

describe('normalizePhone', () => {
  it.each(saisiesTelephone)('« %s » devient « %s »', (saisie, attendu) => {
    expect(normalizePhone(saisie)).toBe(attendu);
  });

  it('laisse passer l’absence de numéro', () => {
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone(undefined)).toBeUndefined();
  });

  it('ne change plus un numéro déjà rangé', () => {
    for (const [, attendu] of saisiesTelephone) {
      expect(normalizePhone(attendu)).toBe(attendu);
    }
  });
});

describe('Chaque formulaire range le numéro avant la base', () => {
  const SAISIE = '+33 6.61.19.17.37';
  const RANGE = '06 61 19 17 37';

  it('l’inscription', () => {
    const { data } = RegisterSchema.safeParse({
      email: 'camille@example.org',
      firstName: 'Camille',
      lastName: 'Renard',
      phone: SAISIE,
      address: '2 place de la Mairie',
      cguVersion: CGU_VERSION,
    });
    expect(data.phone).toBe(RANGE);
  });

  it('la fiche producteur, à la création comme à la modification', () => {
    const fiche = { name: 'Ferme', description: 'Légumes', email: 'ferme@example.org', phone: SAISIE };
    expect(ProducerSchema.safeParse(fiche).data.phone).toBe(RANGE);
    expect(UpdateProducerSchema.safeParse({ phone: SAISIE }).data.phone).toBe(RANGE);
    expect(UpdateProducerSchema.safeParse({}).data.phone).toBeUndefined();
  });

  it('la candidature producteur', () => {
    const { data } = ProducerInquirySchema.safeParse({
      firstName: 'Nadia',
      lastName: 'Benali',
      email: 'nadia@example.net',
      phone: SAISIE,
      farmName: 'Ferme des Trois Chênes',
      address: '4 chemin des Prés',
      city: 'Milly-la-Forêt',
      postalCode: '91490',
      products: 'Légumes',
    });
    expect(data.phone).toBe(RANGE);
  });

  it('l’espace producteur, qui peut aussi effacer son numéro', () => {
    expect(OwnFarmSchema.safeParse({ phone: SAISIE }).data.phone).toBe(RANGE);
    expect(OwnFarmSchema.safeParse({ phone: '' }).data.phone).toBe('');
    expect(OwnFarmSchema.safeParse({ phone: null }).data.phone).toBeNull();
  });
});
