/* La carte « Mes informations » modifie le profil avec les règles du serveur, et
   le changement d'email passe par un lien confirmé au clic. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NOM_VALIDE, TELEPHONE_VALIDE, profileError, profileForm } from '../../src/lib/profile';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), 'utf8').replace(/\s+/g, ' ');

const carte = lire('../../src/components/account/ProfileCard.js');
const pageLien = lire('../../src/app/auth/confirm-email-change/[token]/page.js');
const schemas = lire('../../../backend/src/utils/validation.schemas.js');

const profil = (champs = {}) => ({
  firstName: 'Jade', lastName: 'Martin', phone: '06 61 19 17 37',
  street: '12 Rue Des Fleurs', postalCode: '92140', city: 'Clamart', ...champs,
});

describe('Formulaire de profil', () => {
  it('reprend les expressions du serveur', () => {
    expect(schemas).toContain(`const NOM_VALIDE = ${NOM_VALIDE};`);
    expect(schemas).toContain(`const TELEPHONE_VALIDE = ${TELEPHONE_VALIDE};`);
  });

  it('découpe l\'adresse du compte, et garde entière dans la rue une adresse qu\'il ne sait pas découper', () => {
    expect(profileForm({ address: '12 Rue Des Fleurs, 92140 Clamart' })).toMatchObject({
      street: '12 Rue Des Fleurs', postalCode: '92140', city: 'Clamart',
    });
    expect(profileForm({ address: 'Lieu-dit Les Pins' })).toMatchObject({ street: 'Lieu-dit Les Pins', postalCode: '', city: '' });
    expect(profileError(profileForm({ firstName: 'Jade', lastName: 'Martin', phone: '0600000000', address: 'Lieu-dit Les Pins' })))
      .toMatch(/^Adresse incomplète/);
  });

  it('dit les mêmes refus que le serveur', () => {
    expect(profileError(profil())).toBe('');
    expect(profileError(profil({ street: '', postalCode: '', city: '' }))).toBe('');
    expect(profileError(profil({ city: '' }))).toBe('Adresse incomplète : remplissez la rue, le code postal et la ville, ou laissez les trois vides.');
    expect(profileError(profil({ postalCode: '9214' }))).toBe('Code postal invalide (5 chiffres)');
    expect(profileError(profil({ phone: '' }))).toBe('Téléphone requis');
    expect(profileError(profil({ phone: '(06) 61 19 17 37' }))).toBe('Téléphone invalide');
    expect(profileError(profil({ phone: '06.61.19.17.37' }))).toBe('');
    expect(profileError(profil({ firstName: ' ' }))).toBe('Prénom requis');
    expect(profileError(profil({ lastName: 'M4rtin' }))).toBe('Nom invalide');
    expect(profileError(profil({ firstName: '-' }))).toBe('Prénom invalide');
    expect(profileError(profil({ lastName: '́' }))).toBe('Nom invalide');
  });

  it('porte les textes validés et ne renvoie plus vers le formulaire de contact', () => {
    expect(carte).toContain('Ces informations figurent sur vos contrats : un contrat téléchargé après la modification porte les nouvelles. Laissez les trois champs d’adresse vides pour l’effacer.');
    expect(carte).toContain("{working ? 'Enregistrement…' : 'Enregistrer'}");
    expect(carte).toContain("{working ? 'Envoi…' : 'Envoyer le lien de confirmation'}");
    expect(carte).toContain('Changer d’adresse email');
    expect(carte).toContain('label="Votre mot de passe" type="password"');
    expect(carte).not.toContain('/contact');
  });

  it('confirme la nouvelle adresse au clic, jamais au chargement', () => {
    expect(pageLien).toContain('<button className="btn btn-primary" onClick={confirmer}> Confirmer cette adresse </button>');
    expect(pageLien).not.toContain('useEffect');
    expect(pageLien).toContain('La connexion et nos emails passent désormais par cette adresse.');
  });
});
