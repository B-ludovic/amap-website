/* L'Aide de l'administration suit les règlements des autres contrats : la
   saison, la fiche de la commande, les avis à 30 jours et la trésorerie. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const aide = readFileSync(new URL('../../src/app/admin/aide/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Aide : contrats', () => {
  it('la saison nomme le bénéficiaire des règlements, plus l’ordre des chèques', () => {
    expect(aide).toContain('Créer une saison, qui naît en brouillon : le bénéficiaire des règlements et leur nombre maximum, 1 ou 2,');
    expect(aide).not.toContain('l’ordre des chèques et leur nombre maximum');
  });

  it('la fiche de la commande : pointage, plus de date du 2e règlement à choisir', () => {
    expect(aide).not.toContain('en choisissant la date du 2e');
    expect(aide).toContain('Tout autre changement passe par « Corriger » et demande votre mot de passe.');
  });

  it('l’encadré dit le règlement par chèque, le virement « bientôt disponible », les règlements créés, les avis et l’espace adhérent', () => {
    expect(aide).toContain('L’adhérent y règle par chèque, en 1 ou 2 fois ; le virement lui est annoncé « bientôt disponible ».');
    expect(aide).not.toContain('choisit de régler par chèques ou par virements');
    expect(aide).toContain('La signature crée ses règlements, attendus : le 1er à sa première livraison, le 2e un mois plus tard, le même jour du mois (le dernier jour quand ce mois est plus court).');
    expect(aide).toContain('Trente jours avant chaque livraison commandée, l’adhérent reçoit un avis qui la détaille');
    expect(aide).toContain('L’adhérent suit ses règlements, leur état et leur date, depuis son espace.');
  });
});

describe('Aide : trésorerie', () => {
  it('légumes et autres contrats, filtre par contrat, chèques attendus et remise par saison', () => {
    expect(aide).toContain('Tous les chèques et virements de l’association, légumes et autres contrats, rangés par mois d’encaissement.');
    expect(aide).toContain('Choisir un contrat, les légumes ou l’un des autres : les chiffres et la liste suivent.');
    expect(aide).toContain('Filtrer par état : à traiter, chèques attendus, en main ou remis,');
    expect(aide).toContain('Remettre à la ferme, d’un bouton par saison, tous les chèques en main d’une saison d’un autre contrat, sauf ceux d’un contrat annulé.');
    expect(aide).toContain('on les corrige depuis la fiche du contrat légumes, ou de la commande pour les autres contrats.');
    expect(aide).toContain('Les chèques attendus sont ceux des autres contrats : ils naissent à la signature du contrat');
    expect(aide).not.toMatch(/légumes et épicerie|chèques épicerie|ceux de l’épicerie/);
  });
});
