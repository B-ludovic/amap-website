import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getProductIcon, getProduceTerm } from '../../src/constants/productIcons.js';

const PUBLIC = fileURLToPath(new URL('../../public', import.meta.url));

const ATTENDUS = [
  ['Betterave', '/icons/betterave.png'],
  ['Céleri branche', '/icons/celeri-branche.png'],
  ['Cerfeuil tubéreux', '/icons/cerfeuil-tubereux.png'],
  ['Chicorée frisée', '/icons/chicoree-frisee.png'],
  ['Crosne', '/icons/crosne.png'],
  ['Potimarron', '/icons/potimarron.png'],
  ['Pourpier', '/icons/pourpier.png'],
  ['Scorsonère', '/icons/scorsonere.png'],
  ['Topinambour', '/icons/topinambour.png'],
  ['Cassis', '/icons/myrtille.svg'],
  ['Groseille', '/icons/myrtille.svg'],
  ['Groseille à maquereau', '/icons/myrtille.svg'],
];

describe('Pictogrammes des produits du catalogue', () => {
  it.each(ATTENDUS)('%s reçoit son pictogramme, présent dans public/', (nom, chemin) => {
    expect(getProductIcon(nom)).toBe(chemin);
    expect(existsSync(PUBLIC + chemin)).toBe(true);
  });

  it.each(['Céleri-rave', 'Cerfeuil', "Pourpier d'hiver", 'Pourpier d’hiver'])(
    '%s, une autre plante, reste sans pictogramme',
    (nom) => {
      expect(getProductIcon(nom)).toBeNull();
    },
  );

  it.each(['Paleron de bœuf', 'Bœuf haché', 'Bavette de bœuf', 'Bouillon de volaille', 'Caille', 'Jamais'])(
    '%s ne reçoit pas le pictogramme d’un mot qu’il contient sans le commencer',
    (nom) => {
      expect(getProductIcon(nom)).toBeNull();
    },
  );

  it.each([
    ['Œufs fermiers', '/icons/oeuf.svg'],
    ['Poivron corne de bœuf', '/icons/poivron.svg'],
    ["Huile d'olive", '/icons/olive.svg'],
    ['Mini-carottes', '/icons/carotte.svg'],
    ['Tomates cerises', '/icons/tomate.svg'],
  ])('%s garde son pictogramme, le motif commençant un mot', (nom, chemin) => {
    expect(getProductIcon(nom)).toBe(chemin);
  });

  it('ne tire pas « oeuf » du titre du pot-au-feu de bœuf', () => {
    expect(getProduceTerm('Pot-au-feu de bœuf aux légumes d\'hiver')).toBeNull();
  });
});
