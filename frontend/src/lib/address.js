/* « 12 Rue Des Fleurs, 92140 Clamart » → ses trois champs de saisie. Le serveur
   compose l'adresse sous cette forme ; une autre forme laisse les champs vides. */
const ADDRESS = /^(.+),\s*(\d{5})\s+(.+)$/;

export function splitAddress(value) {
  const match = ADDRESS.exec(String(value ?? '').trim());
  if (!match) return { street: '', postalCode: '', city: '' };
  return { street: match[1].trim(), postalCode: match[2], city: match[3].trim() };
}
