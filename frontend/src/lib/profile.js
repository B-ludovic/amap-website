import { splitAddress } from './address';

// Mêmes règles et mêmes mots que ProfileSchema (backend/src/utils/validation.schemas.js).
export const NOM_VALIDE = /^(?=.*\p{L})[\p{L}\p{M}\s'’-]+$/u;
export const TELEPHONE_VALIDE = /^[0-9+\s.-]{6,20}$/;

/* Une adresse qu'on ne sait pas découper reste entière dans la rue : laissée
   vide, elle serait effacée à l'enregistrement. */
export function profileForm(user) {
  const address = splitAddress(user?.address);
  return {
    firstName: user?.firstName ?? '',
    lastName: user?.lastName ?? '',
    phone: user?.phone ?? '',
    street: address.street || (user?.address ?? ''),
    postalCode: address.postalCode,
    city: address.city,
  };
}

const nomError = (value, libelle) => {
  if (!value) return `${libelle} requis`;
  if (value.length > 80) return `${libelle} : 80 caractères maximum`;
  if (!NOM_VALIDE.test(value)) return `${libelle} invalide`;
  return '';
};

export function profileError(form) {
  const v = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, String(value ?? '').trim()]));

  const nom = nomError(v.firstName, 'Prénom') || nomError(v.lastName, 'Nom');
  if (nom) return nom;
  if (!v.phone) return 'Téléphone requis';
  if (!TELEPHONE_VALIDE.test(v.phone)) return 'Téléphone invalide';

  const remplis = [v.street, v.postalCode, v.city].filter(Boolean).length;
  if (remplis > 0 && remplis < 3) {
    return 'Adresse incomplète : remplissez la rue, le code postal et la ville, ou laissez les trois vides.';
  }
  if (remplis === 3 && !/^\d{5}$/.test(v.postalCode)) return 'Code postal invalide (5 chiffres)';
  return '';
}
