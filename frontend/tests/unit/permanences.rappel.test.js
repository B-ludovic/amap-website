/* Les consignes d'une permanence partent aux bénévoles : le formulaire le dit à
   qui les écrit, et l'Aide dit quand part le rappel. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (relatif) => readFileSync(fileURLToPath(new URL(`../../${relatif}`, import.meta.url)), 'utf8');

describe('Consignes et rappel de permanence', () => {
  it('le champ Consignes annonce qu\'elles partent par email', () => {
    const champ = lire('src/components/admin/ShiftModal.js').split('id="sh-notes"')[1].split('</div>')[0].replace(/\s+/g, ' ');

    expect(champ).toContain('aria-describedby="sh-notes-hint"');
    expect(champ).toContain('<p id="sh-notes-hint" className="admin-field-hint"> Envoyées par email aux bénévoles confirmés. </p>');
  });

  it('l\'Aide dit où vont les consignes et quand part le rappel', () => {
    const fiche = lire('src/app/admin/aide/page.js').split('title: \'Permanences\'')[1].split('title: ')[0];

    expect(fiche).toContain('dans l’email de confirmation et dans le rappel');
    expect(fiche).toContain('trois jours avant, à partir de 9 h');
  });

  it('l\'écran des courriels a un libellé pour le rappel', () => {
    expect(lire('../backend/prisma/schema.prisma')).toContain('  SHIFT_REMINDER\n');
    expect(lire('src/app/admin/emails/page.js')).toMatch(/ {2}SHIFT_REMINDER: +'Rappel de permanence'/);
  });
});
