// Normalise un prénom : première lettre en majuscule, reste en minuscule.

const normalizeFirstName = (str) => {
  if (!str) return str;
  const s = str.trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// Normalise un nom de famille : tout en majuscules.

const normalizeLastName = (str) => {
  if (!str) return str;
  return str.trim().toUpperCase();
};

// Normalise un texte en title case : première lettre de chaque mot en majuscule.
// Ex: "la ferme des petits pois" → "La Ferme Des Petits Pois"
// Ex: "11 rue de la paix" → "11 Rue De La Paix"

const normalizeTitleCase = (str) => {
  if (!str) return str;
  return str
    .trim()
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
};

// Normalise un nom de produit : espaces resserrés, première lettre en majuscule.
// Le reste garde la saisie, pour les noms propres et sigles.
// Ex: "champignon  de Paris" → "Champignon de Paris"

const normalizeProductName = (str) => {
  if (!str) return str;
  const s = str.replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// Normalise un email : sans espaces autour, tout en minuscules.
// RegisterSchema écrit déjà l'email sous cette forme en base ; toute lecture par
// email doit donc appliquer exactement la même transformation, sinon un clavier
// de téléphone qui met une majuscule automatique suffit à ne plus trouver le compte.

const normalizeEmail = (str) => String(str ?? '').trim().toLowerCase();

// Normalise un numéro français en paires : « 0661191737 », « 06.61.19.17.37 »
// et « +33 6 61 19 17 37 » deviennent « 06 61 19 17 37 ». Un numéro étranger
// ou incomplet garde sa saisie, espaces resserrés.
// La migration 20261201120000_phone_pairs applique la même règle en SQL.

const FRENCH_NATIONAL = /^0[1-9]\d{8}$/;

const normalizePhone = (str) => {
  if (str == null) return str;
  const typed = String(str).replace(/\s+/g, ' ').trim();
  const compact = typed.replace(/[^\d+]/g, '');
  const national = /^(\+|00)33/.test(compact)
    ? `0${compact.replace(/^(\+|00)33/, '').replace(/^0/, '')}`
    : compact;

  if (!FRENCH_NATIONAL.test(national)) return typed;
  return national.match(/\d{2}/g).join(' ');
};

export {
  normalizeFirstName,
  normalizeLastName,
  normalizeTitleCase,
  normalizeProductName,
  normalizeEmail,
  normalizePhone
};
