/* Retraits restants sur un contrat : les paniers que son prix paie, moins ceux
   déjà retirés. Une seule fonction, lue par la liste et par la fiche de détail,
   pour qu'elles ne se contredisent pas à l'écran. */
export function computeRemainingPickups({ deliveredWeeks, pickupsDone = 0 }) {
  return Math.max(0, deliveredWeeks - pickupsDone);
}
