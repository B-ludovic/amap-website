/* La pause des contrats légumes est retirée : aucune page ne la promet, l'espace
   adhérent n'en tient plus le compte et l'équipe n'a plus de bouton pour la poser.
   Seul reste le libellé « En pause » d'un ancien contrat gardé en base. */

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

  it('l’espace adhérent ne garde que le libellé d’un ancien contrat en pause', () => {
    const compte = lire('app/compte/page.js').replace("PAUSED: { label: 'En pause', tone: ' is-soon' },", '');
    expect(compte).not.toMatch(/pause/i);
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
