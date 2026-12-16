/* « Candidatures de fermes » et « Accès espace producteur » se confondent : chaque
   écran dit à quelles fermes il s'adresse et renvoie vers l'autre. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ecran = (dossier) => readFileSync(fileURLToPath(new URL(`../../src/app/admin/${dossier}/page.js`, import.meta.url)), 'utf8');

describe('Les deux files de demandes des fermes', () => {
  it.each([
    ['demandes-producteurs', 'Nouvelles fermes', 'acces-producteurs'],
    ['acces-producteurs', 'Fermes déjà partenaires', 'demandes-producteurs'],
  ])('%s s\'annonce « %s » et renvoie vers %s', (dossier, repere, autre) => {
    const source = ecran(dossier);
    expect(source).toContain(`admin-page-eyebrow">${repere}</p>`);
    expect(source).toContain(`<Link href="/admin/${autre}">`);
  });

  it('acces-producteurs laisse la fiche de la ferme à l\'équipe', () => {
    const source = ecran('acces-producteurs').replace(/\s+/g, ' ');
    expect(source).toContain('gérer elle-même les produits et les absences de cette ferme ; la fiche de la ferme reste à l&apos;équipe.');
  });
});
