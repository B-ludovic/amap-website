/* Le formulaire de l'équipe pour une ferme porte ce que les autres contrats
   impriment : la rue, l'exploitant·e et le SIRET. Ils partent avec la fiche à
   chaque enregistrement, sans quoi le serveur les effacerait. */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const chemin = (relatif) => fileURLToPath(new URL(`../../${relatif}`, import.meta.url));
const page = readFileSync(chemin('src/app/admin/producteurs/page.js'), 'utf8').replace(/\s+/g, ' ');

describe('Fiche d\'une ferme, section Contrats', () => {
  it('a sa section', () => {
    expect(page).toContain('<span className="admin-mono-label admin-farm-section-label"> Contrats </span>');
  });

  it('lit et renvoie la rue, l\'exploitant·e et le SIRET avec la fiche', () => {
    for (const champ of ['address', 'representative', 'siret']) {
      expect(page).toContain(`${champ}: '',`);
      expect(page).toContain(`${champ}: producer.${champ} ?? '',`);
      expect(page).toContain(`value={form.${champ}} onChange={setField('${champ}')}`);
    }
  });

  it('nomme ses champs et dit où ils s\'impriment', () => {
    expect(page).toContain('<label htmlFor="pr-address" className="admin-field-label">Adresse (rue)</label>');
    expect(page).toContain('<label htmlFor="pr-representative" className="admin-field-label">Exploitant·e</label>');
    expect(page).toContain('<label htmlFor="pr-siret" className="admin-field-label">SIRET</label>');
    expect(page).toContain('Figure avec la ville sur les autres contrats, jamais sur la fiche publique.');
    expect(page).toContain('Imprimés sur les autres contrats. Le SIRET ne paraît jamais sur la page publique ; l&apos;exploitant·e, seulement pour la ferme principale.');
  });

  it('n\'a plus de double mort : la modale jamais montée est retirée', () => {
    expect(existsSync(chemin('src/components/admin/ProducerModal.js'))).toBe(false);
  });
});
