/* Ce que l'écran du journal d'audit montre d'une ligne : sa cible, même sans
   libellé, et ses détails, même quand ils contiennent un objet. */

import { describe, it, expect } from 'vitest';
import { formatDetails, targetOf } from '../../src/lib/auditLog.js';

describe('Cible d\'une ligne', () => {
  it('montre le libellé quand la ligne en porte un', () => {
    expect(targetOf({ targetLabel: 'Carottes', targetId: 'produit-a', targetType: 'PRODUCT' }))
      .toEqual({ text: 'Carottes', isId: false, type: 'PRODUCT' });
  });

  it('montre l\'identifiant d\'un refus du producteur, qui n\'a pas de libellé', () => {
    expect(targetOf({ targetLabel: null, targetId: '3f2b9c1e-7a4d-4e8b-9c0f-1a2b3c4d5e6f', targetType: 'PRODUCT' }))
      .toEqual({ text: '3f2b9c1e-7a4d-4e8b-9c0f-1a2b3c4d5e6f', isId: true, type: 'PRODUCT' });
  });

  it('ne montre rien quand la ligne n\'a ni libellé ni identifiant', () => {
    expect(targetOf({ targetLabel: null, targetId: null, targetType: null })).toBeNull();
  });
});

describe('Détails d\'une ligne', () => {
  it('affiche l\'avant et l\'après en JSON, jamais [object Object]', () => {
    const texte = formatDetails({
      before: { name: 'Carottes', isActive: true },
      after: { name: 'Carottes nouvelles', isActive: false },
    });

    expect(texte).toBe('before: {"name":"Carottes","isActive":true} · after: {"name":"Carottes nouvelles","isActive":false}');
    expect(texte).not.toContain('[object Object]');
  });

  it('affiche une liste en JSON, vide comprise', () => {
    expect(formatDetails({ champs: ['phone', 'image'] })).toBe('champs: ["phone","image"]');
    expect(formatDetails({ champs: [] })).toBe('champs: []');
  });

  it('garde les valeurs simples telles quelles', () => {
    expect(formatDetails({ motif: 'VALIDATION', geste: 'MODIFIER_PRODUIT', wasActive: false, before: null }))
      .toBe('motif: VALIDATION · geste: MODIFIER_PRODUIT · wasActive: false · before: null');
  });

  it('affiche un tiret quand la ligne n\'a pas de détails', () => {
    expect(formatDetails(null)).toBe('—');
  });
});
