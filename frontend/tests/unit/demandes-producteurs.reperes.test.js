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

const lire = (relatif) => readFileSync(fileURLToPath(new URL(`../../${relatif}`, import.meta.url)), 'utf8');

describe('Avis à l\'équipe au dépôt d\'une demande', () => {
  it.each(['Permanences', 'Demandes d’abonnements', 'Candidatures de fermes', 'Accès espace producteur'])('l\'Aide le dit pour %s', (titre) => {
    const fiche = lire('src/app/admin/aide/page.js').split(`title: '${titre}'`)[1].split('title: ')[0];
    expect(fiche).toContain('part par email à la boîte de l’AMAP');
  });

  it('l\'écran des courriels a un libellé pour chacun', () => {
    for (const kind of ['SUBSCRIPTION_REQUEST_NOTICE', 'PRODUCER_INQUIRY_NOTICE', 'PRODUCER_ACCESS_REQUEST_NOTICE', 'SHIFT_PROPOSAL_NOTICE']) {
      expect(lire('../backend/prisma/schema.prisma')).toContain(`  ${kind}\n`);
      expect(lire('src/app/admin/emails/page.js')).toContain(`  ${kind}:`);
    }
  });
});

describe('Courriels d\'un accès producteur', () => {

  it('l\'Aide dit quand la personne est prévenue', () => {
    const aide = lire('src/app/admin/aide/page.js');

    expect(aide).toContain('Un email prévient la personne quand l’accès est accordé, refusé, retiré, rétabli ou change de fiche, sans motif en cas de refus ; rouvrir une demande n’envoie rien.');
    expect(aide).not.toContain('Aucun email ne prévient');
  });

  it('l\'écran des courriels a un libellé pour chacun', () => {
    const schema = lire('../backend/prisma/schema.prisma');
    const kinds = [...new Set(schema.match(/^ {2}PRODUCER_ACCESS_(?:APPROVED|REJECTED|REVOKED)$/gm))].map((k) => k.trim());

    expect(kinds).toHaveLength(3);
    for (const kind of kinds) expect(lire('src/app/admin/emails/page.js')).toContain(`  ${kind}:`);
  });
});
