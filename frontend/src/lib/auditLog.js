// Un objet ou une liste passe en JSON : interpolé, il s'afficherait [object Object].
export const formatDetails = (details) => {
  if (!details) return '—';
  return Object.entries(details)
    .map(([cle, valeur]) => `${cle}: ${valeur !== null && typeof valeur === 'object' ? JSON.stringify(valeur) : valeur}`)
    .join(' · ');
};

// Sans libellé, l'identifiant : les refus de l'espace producteur ne portent que lui.
export const targetOf = ({ targetLabel, targetId, targetType }) => {
  if (!targetLabel && !targetId) return null;
  return { text: targetLabel || targetId, isId: !targetLabel, type: targetType ?? null };
};
