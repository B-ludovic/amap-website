/* Le bouton dit que la commande engage à payer, et chaque écran dit que l'équipe
   accepte au nom de la ferme, avec qui le contrat est conclu. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const page = readFileSync(
  fileURLToPath(new URL('../../src/app/compte/contrat-epicerie/page.js', import.meta.url)),
  'utf8'
).replace(/\s+/g, ' ');

describe('Contrat épicerie, engagement', () => {
  it('le bouton engage à payer', () => {
    expect(page).toContain("{sending ? 'Envoi en cours…' : 'M’engager à payer cette commande'}");
    expect(page).not.toContain('Envoyer ma commande');
  });

  it('le formulaire, l’écran après envoi et l’écran d’acceptation nomment la ferme comme partie', () => {
    expect(page).toContain('L’équipe accepte votre commande au nom de la ferme : elle devient alors votre contrat avec elle.');
    expect(page).toContain('elle devient votre contrat avec la ferme quand l’équipe l’accepte en son nom.');
    expect(page).toContain('est acceptée au nom de la ferme : c’est votre contrat avec elle, réglé en');
    expect(page).not.toMatch(/devienne votre contrat|est acceptée : c’est votre contrat/);
  });
});
