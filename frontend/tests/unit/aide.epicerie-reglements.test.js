/* L'Aide de l'administration suit les règlements épicerie : la saison, la
   fiche de la commande, les avis à 30 jours et la trésorerie. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const aide = readFileSync(new URL('../../src/app/admin/aide/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Aide : œufs et épicerie', () => {
  it('la saison nomme le bénéficiaire des règlements, plus l’ordre des chèques', () => {
    expect(aide).toContain('la ferme, le bénéficiaire des règlements et leur nombre maximum, 1 ou 2,');
    expect(aide).not.toContain('l’ordre des chèques et leur nombre maximum');
  });

  it('la fiche de la commande : date du 2e règlement et pointage', () => {
    expect(aide).toContain('Accepter une commande en 2 règlements en choisissant la date du 2e, 1 à 2 mois après la première livraison de l’adhérent.');
    expect(aide).toContain('Tout autre changement passe par « Corriger » et demande votre mot de passe.');
  });

  it('l’encadré dit le choix de l’adhérent, les règlements créés, les avis et l’espace adhérent', () => {
    expect(aide).toContain('L’adhérent y choisit de régler par chèques ou par virements, en 1 ou 2 fois. Ce choix ne se change pas à l’acceptation');
    expect(aide).toContain('L’acceptation crée ses règlements, attendus : le 1er à sa première livraison, le 2e à la date que vous choisissez.');
    expect(aide).toContain('Trente jours avant chaque livraison commandée, l’adhérent reçoit un avis qui la détaille');
    expect(aide).toContain('L’adhérent suit ses règlements, leur état et leur date, depuis son espace.');
  });
});

describe('Aide : trésorerie', () => {
  it('légumes et épicerie, filtre par contrat, chèques attendus et remise par saison', () => {
    expect(aide).toContain('Tous les chèques et virements de l’association, légumes et épicerie, rangés par mois d’encaissement.');
    expect(aide).toContain('Choisir un contrat, les légumes ou l’épicerie : les chiffres et la liste suivent.');
    expect(aide).toContain('Filtrer par état : à traiter, chèques attendus, en main ou remis,');
    expect(aide).toContain('Remettre à la ferme, d’un bouton par saison, tous les chèques épicerie en main de cette saison.');
    expect(aide).toContain('Les chèques attendus sont ceux de l’épicerie');
  });
});
