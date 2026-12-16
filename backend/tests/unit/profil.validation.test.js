/* Le profil se modifie avec les règles de l'inscription ; l'adresse va par trois
   champs, tous remplis ou tous vides. */

import { describe, it, expect } from 'vitest';
import { EmailChangeSchema, ProfileSchema } from '../../src/utils/validation.schemas.js';

const profil = (champs = {}) => ({
  firstName: 'Jade',
  lastName: 'Martin',
  phone: '0661191737',
  street: '12 rue des Fleurs',
  postalCode: '92140',
  city: 'Clamart',
  ...champs,
});

const erreur = (resultat) => resultat.error?.issues[0].message;

describe('ProfileSchema', () => {
  it('accepte un profil complet et met le téléphone en paires', () => {
    const { success, data } = ProfileSchema.safeParse(profil());
    expect(success).toBe(true);
    expect(data.phone).toBe('06 61 19 17 37');
  });

  it('accepte les trois champs d\'adresse vides, pour l\'effacer', () => {
    const { success, data } = ProfileSchema.safeParse(profil({ street: '', postalCode: '', city: '' }));
    expect(success).toBe(true);
    expect(data).toMatchObject({ street: '', postalCode: '', city: '' });
  });

  it('refuse une adresse remplie à moitié', () => {
    expect(erreur(ProfileSchema.safeParse(profil({ city: ' ' })))).toBe(
      'Adresse incomplète : remplissez la rue, le code postal et la ville, ou laissez les trois vides.'
    );
  });

  it('refuse un code postal qui n\'a pas cinq chiffres', () => {
    expect(erreur(ProfileSchema.safeParse(profil({ postalCode: '9214' })))).toBe('Code postal invalide (5 chiffres)');
  });

  it('garde le téléphone obligatoire, avec la règle du serveur', () => {
    expect(erreur(ProfileSchema.safeParse(profil({ phone: '' })))).toBe('Téléphone requis');
    expect(erreur(ProfileSchema.safeParse(profil({ phone: undefined })))).toBe('Téléphone requis');
    expect(erreur(ProfileSchema.safeParse(profil({ phone: '(06) 61 19 17 37' })))).toBe('Téléphone invalide');
    expect(ProfileSchema.safeParse(profil({ phone: '06.61.19.17.37' })).success).toBe(true);
  });

  it('applique aux noms la règle de l\'inscription', () => {
    expect(erreur(ProfileSchema.safeParse(profil({ firstName: '' })))).toBe('Prénom requis');
    expect(erreur(ProfileSchema.safeParse(profil({ lastName: 'M4rtin' })))).toBe('Nom invalide');
    expect(ProfileSchema.safeParse(profil({ firstName: 'Anne-Lise', lastName: 'N’Diaye' })).success).toBe(true);
    expect(erreur(ProfileSchema.safeParse(profil({ firstName: '-' })))).toBe('Prénom invalide');
    expect(erreur(ProfileSchema.safeParse(profil({ lastName: '\'' })))).toBe('Nom invalide');
  });
});

describe('EmailChangeSchema', () => {
  it('écrit l\'adresse en minuscules, sans espaces', () => {
    expect(EmailChangeSchema.parse({ email: '  Jade@Example.FR ' }).email).toBe('jade@example.fr');
  });

  it('refuse une adresse mal formée', () => {
    expect(erreur(EmailChangeSchema.safeParse({ email: 'jade@' }))).toBe('Email invalide');
  });
});
