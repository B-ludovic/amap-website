/* Le panneau des demandes d'un autre contrat, vu par l'équipe : un statut par
   état, l'accord échu quand sa saison ferme, la saison de l'accord dite en
   clair, et une confirmation avant toute décision définitive. */

import { describe, it, expect } from 'vitest';
import { FILTERS, DECIDED, accordFor, confirmations, statusOf } from '../../src/lib/extraContractRequests.js';

describe('Statut d\'une demande', () => {
  it('un libellé et une teinte par état', () => {
    expect(['PENDING', 'IN_PROGRESS', 'APPROVED', 'REJECTED'].map((status) => statusOf({ status }))).toEqual([
      { label: 'En attente', tone: 'admin-badge-amber' },
      { label: 'À l’étude', tone: 'admin-badge-brown' },
      { label: 'Acceptée', tone: 'admin-badge-green' },
      { label: 'Refusée', tone: '' },
    ]);
  });

  it('un accord dont la saison est close est échu ; ouverte ou à venir, il reste accepté', () => {
    expect(statusOf({ status: 'APPROVED', season: { status: 'CLOSED' } })).toEqual({ label: 'Accord échu', tone: '' });
    expect(statusOf({ status: 'APPROVED', season: { status: 'OPEN' } }).label).toBe('Acceptée');
    expect(statusOf({ status: 'APPROVED', season: null }).label).toBe('Acceptée');
    expect(statusOf({ status: 'REJECTED', season: { status: 'CLOSED' } }).label).toBe('Refusée');
  });

  it('filtres et décisions définitives', () => {
    expect(FILTERS.map((filtre) => filtre.label)).toEqual(['Toutes', 'En attente', 'À l’étude', 'Acceptées', 'Refusées']);
    expect(FILTERS.map((filtre) => filtre.key)).toEqual(['ALL', 'PENDING', 'IN_PROGRESS', 'APPROVED', 'REJECTED']);
    expect(DECIDED).toEqual(['APPROVED', 'REJECTED']);
  });
});

describe('Saison de l\'accord', () => {
  it('la saison ouverte, la prochaine à ouvrir, ou la saison close qui le rend échu', () => {
    expect(accordFor({ label: 'Œufs printemps 2027', status: 'OPEN' })).toBe('Œufs printemps 2027');
    expect(accordFor(null)).toBe('la prochaine saison à ouvrir');
    expect(accordFor({ label: 'Œufs printemps 2027', status: 'CLOSED' })).toBe('Œufs printemps 2027, saison close : l’accord est échu');
  });
});

describe('Confirmations', () => {
  it('nomment l\'adhérent, l\'email, et disent la décision définitive, sans pronom', () => {
    const { APPROVED, REJECTED } = confirmations({ firstName: 'Camille', lastName: 'Martin' });

    expect(APPROVED).toEqual({
      title: 'Accepter cette demande ?',
      message: 'Camille Martin pourra remplir son contrat pour la saison ouverte, ou pour la prochaine à ouvrir, et pour celle-là seulement. Un email le lui annonce. La décision ne se change plus.',
    });
    expect(REJECTED).toEqual({
      title: 'Refuser cette demande ?',
      message: 'Un email l’annonce à Camille Martin, sans motif ; une nouvelle demande reste possible. La décision ne se change plus.',
    });
    expect(REJECTED.message).not.toMatch(/\b(Elle|Il)\b/);
  });
});
