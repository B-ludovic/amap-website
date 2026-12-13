/* La pause des contrats légumes est retirée : aucune page ne la promet, ni
   l'espace adhérent ni l'administration n'en parlent plus, et l'équipe n'a plus
   de bouton pour la poser. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../src/${chemin}`, import.meta.url), 'utf8');

const PUBLIQUES = [
  'app/faq/page.js',
  'app/faq/layout.js',
  'app/nos-abonnements/SubscriptionsClient.js',
  'app/auth/login/page.js',
  'app/contact/page.js',
  'constants/subscriptions.js',
];

describe('Retrait de la pause', () => {
  it.each(PUBLIQUES)('%s ne parle plus de pause', (chemin) => {
    expect(lire(chemin)).not.toMatch(/pause/i);
  });

  it.each([
    'app/compte/page.js',
    'app/admin/page.js',
    'app/admin/abonnements/page.js',
  ])('%s ne parle plus de pause', (chemin) => {
    expect(lire(chemin)).not.toMatch(/pause|PAUSED/i);
  });

  it('l’Aide filtre les abonnements par les états qui existent', () => {
    expect(lire('app/admin/aide/page.js')).toContain("'Filtrer par état (actif, en attente, expiré, résilié) et par formule.'");
  });

  it('le tableau de bord compte les actifs seuls, et la distribution n’a plus de ligne de pause', () => {
    const tableau = lire('app/admin/page.js').replace(/\s+/g, ' ');
    expect(tableau).toContain("{stats.activeSubscriptions} {plural(stats.activeSubscriptions, 'actif', 'actifs')} </span>");
    expect(tableau).toContain('<span className="admin-next-row-label">Paniers à préparer</span> <span className="admin-next-row-value">{stats.activeSubscriptions}</span> </div> <div className="admin-next-row"> <span className="admin-next-row-label">Bénévoles inscrits</span>');
  });

  it('le README ne parle plus que de contrats en attente ou actifs', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    expect(readme).toContain('chaque contrat actif qui finit le 31 décembre reçoit une fois');
    expect(readme).toContain('un adhérent qui a déjà un contrat en attente ou actif sur la même période');
  });

  it('l’équipe n’a plus de bouton pour mettre en pause ou reprendre', () => {
    const fiche = lire('app/admin/abonnements/page.js');
    expect(fiche).not.toContain('Mettre en pause');
    expect(fiche).not.toContain('Reprendre');
    expect(fiche).not.toContain('Pauses posées');
  });

  it('le client de l’API n’appelle plus les routes de pause', () => {
    const api = lire('lib/api.js');
    expect(api).not.toContain('/pause`');
    expect(api).not.toContain('/resume`');
  });
});
