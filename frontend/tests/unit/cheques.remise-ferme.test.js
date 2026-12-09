/* Circuit des chèques : en main, remis à la ferme, rejeté, rendu. Les écrans ne
   parlent plus de banque ni de retard, et le mois d'encaissement se lit à Paris. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parisMonthYear } from '../../src/lib/format.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Mois d\'encaissement à Paris', () => {
  it.each([
    ['2027-08-31T22:00:00Z', 'septembre 2027'],
    ['2027-01-31T23:30:00Z', 'février 2027'],
    ['2027-10-31T00:30:00Z', 'octobre 2027'],
    ['2027-10-31T23:30:00Z', 'novembre 2027'],
    ['2027-03-31T22:30:00Z', 'avril 2027'],
  ])('%s se lit %s', (date, attendu) => {
    expect(parisMonthYear(date)).toBe(attendu);
  });

  it('suit Intl heure par heure sur trois ans', () => {
    const temoin = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
    const ecarts = [];
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2029, 0, 1); t += 3600000) {
      const date = new Date(t);
      if (parisMonthYear(date) !== temoin.format(date)) ecarts.push(date.toISOString());
    }
    expect(ecarts).toEqual([]);
  });

  it('rend un tiret pour une date absente ou illisible', () => {
    expect(parisMonthYear(null)).toBe('—');
    expect(parisMonthYear('pas une date')).toBe('—');
  });

  it('n\'emploie pas Intl, proscrit dans ce fichier', () => {
    expect(lire('src/lib/format.js')).not.toContain('Intl.DateTimeFormat');
  });
});

describe('Remise à la ferme', () => {
  it('l\'API poste la remise d\'un contrat', () => {
    expect(lire('src/lib/api.js')).toContain(
      'remitCheques: async (subscriptionId) => { return fetchAPI(`/subscriptions/${subscriptionId}/cheques/remit`, { method: \'POST\', requiresAuth: true, }); },',
    );
  });

  it('la fiche abonnement porte le bouton et compte les chèques en main', () => {
    const fiche = lire('src/app/admin/abonnements/page.js');
    expect(fiche).toContain('await api.subscriptions.remitCheques(selected.id);');
    expect(fiche).toContain('const enMain = cheques.filter((cheque) => !isTransfer(cheque) && cheque.status === \'RECEIVED\').length;');
    expect(fiche).toContain('Remis à la ferme ({enMain})');
  });
});

describe('Plus de banque ni de retard', () => {
  it.each([
    'src/app/admin/abonnements/page.js',
    'src/app/admin/tresorerie/page.js',
    'src/components/admin/ChequeCorrectionModal.js',
    'src/app/compte/page.js',
  ])('%s ne connaît plus les anciens états', (chemin) => {
    const source = lire(chemin);
    expect(source).not.toMatch(/DEPOSITED|SUCCEEDED|depositedAt|paidAt|enRetard|en banque/);
  });

  it('la trésorerie n\'a plus de sélection groupée ni de ligne en retard', () => {
    const source = lire('src/app/admin/tresorerie/page.js');
    const style = lire('src/styles/admin/treasury.css');
    expect(source).not.toMatch(/is-late|admin-treasury-bar|admin-treasury-check/);
    expect(style).not.toMatch(/is-late|admin-treasury-bar|admin-treasury-check|admin-treasury-late/);
  });

  it('l\'adhérent lit le mois d\'encaissement de chaque chèque', () => {
    const compte = lire('src/app/compte/page.js');
    expect(compte).toContain('RECEIVED: (cheque) => `encaissement par la ferme en ${parisMonthYear(cheque.dueDate)}`');
    expect(compte).toContain('REMITTED: (cheque) => `remis à la ferme, encaissement en ${parisMonthYear(cheque.dueDate)}`');
  });

  it('le tableau de bord compte ce qui est reçu', () => {
    const tableau = lire('src/app/admin/page.js');
    expect(tableau).toContain('Règlements — chèques et virements reçus');
    expect(tableau).toContain('>Reçu<');
    expect(tableau).toContain('>Reste à recevoir<');
    expect(tableau).not.toMatch(/Encaissé|Reste à encaisser/);
  });

  it('l\'Aide décrit la remise et ne parle plus de dépôt en banque', () => {
    const aide = lire('src/app/admin/aide/page.js');
    expect(aide).toContain('Remettre à la ferme, d’un bouton, les chèques en main d’un contrat');
    expect(aide).toContain('jusqu’au règlement : chèque remis à la ferme ou virement reçu.');
    expect(aide).not.toMatch(/déposés en banque|en retard, en banque|ce qui reste à encaisser/);
  });
});
