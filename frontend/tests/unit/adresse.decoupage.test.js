import { describe, it, expect } from 'vitest';
import { splitAddress } from '../../src/lib/address.js';

const VIDE = { street: '', postalCode: '', city: '' };

describe('L’adresse du compte préremplit la demande d’abonnement', () => {
  it('retrouve les trois champs de l’adresse composée par le serveur', () => {
    expect(splitAddress('12 Rue Des Fleurs, 92140 Clamart')).toEqual({
      street: '12 Rue Des Fleurs',
      postalCode: '92140',
      city: 'Clamart',
    });
  });

  it('garde la virgule d’une rue qui en contient une', () => {
    expect(splitAddress('Bâtiment B, 3 Allée Des Lilas, 92140 Clamart').street)
      .toBe('Bâtiment B, 3 Allée Des Lilas');
  });

  it('laisse les champs vides sans adresse, ou devant une forme inconnue', () => {
    expect(splitAddress(null)).toEqual(VIDE);
    expect(splitAddress('')).toEqual(VIDE);
    expect(splitAddress('340 Avenue du Général De Gaulle')).toEqual(VIDE);
  });
});
