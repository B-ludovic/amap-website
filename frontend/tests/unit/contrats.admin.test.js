/* Écran « Contrats » : l'adresse proposée depuis le nom, le badge de visibilité et les champs figés. */

import { describe, it, expect } from 'vitest';
import { LOCK_HINTS, contractPage, proposeSlug, visibility } from '../../src/lib/extraContractAdmin.js';

describe('Adresse proposée depuis le nom', () => {
  it('retire le mot contrat, les accents et les espaces', () => {
    expect(proposeSlug('Contrat produits laitiers')).toBe('produits-laitiers');
    expect(proposeSlug('Contrat épicerie')).toBe('epicerie');
    expect(proposeSlug('contrat   Œufs frais')).toBe('oeufs-frais');
    expect(proposeSlug('Pommes & poires (bio)')).toBe('pommes-poires-bio');
  });

  it('garde un nom qui ne commence pas par « contrat », et s\'arrête à 40 caractères sans tiret final', () => {
    expect(proposeSlug('Miel de la ferme')).toBe('miel-de-la-ferme');
    expect(proposeSlug('Contrat pains et viennoiseries du fournil de la vallée')).toBe('pains-et-viennoiseries-du-fournil-de-la');
    expect(proposeSlug('Contrat ')).toBe('');
  });
});

describe('Page des adhérents', () => {
  it('se lit sans protocole, sous le domaine du site', () => {
    expect(contractPage('pommes')).toBe('auxptitspois.fr/compte/contrats/pommes');
  });
});

describe('Badge de visibilité', () => {
  it('dit si le contrat est montré ou éteint', () => {
    expect(visibility(true)).toEqual({ label: 'Montré aux adhérents', tone: 'admin-badge-green' });
    expect(visibility(false)).toEqual({ label: 'Éteint', tone: '' });
  });
});

describe('Champs figés', () => {
  it('le type de produits se fige au premier contrat signé', () => {
    expect(LOCK_HINTS.productLabel).toBe('Un contrat est signé : le type de produits imprimé ne change plus.');
  });
});
