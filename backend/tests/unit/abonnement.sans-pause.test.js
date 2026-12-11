/* La pause des contrats légumes est retirée : ni route, ni job, ni courriel.
   La table SubscriptionPause et le statut PAUSED restent en base. */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

const chemin = (fichier) => new URL(`../../src/${fichier}`, import.meta.url);
const lire = (fichier) => readFileSync(chemin(fichier), 'utf8');

describe('Retrait de la pause', () => {
  it('aucune route ne pose ni ne lève une pause', () => {
    const routes = lire('routes/subscriptions.routes.js');
    expect(routes).not.toMatch(/'\/:id\/(pause|resume)'/);
    expect(lire('controllers/subscriptions.controller.js')).not.toMatch(/pauseSubscription|resumeSubscription|subscriptionPause/);
  });

  it('le planificateur n’a plus de job de pause', () => {
    expect(existsSync(chemin('jobs/pauseResume.job.js'))).toBe(false);
    expect(lire('jobs/scheduler.js')).not.toMatch(/pause/i);
  });

  it('les courriels de pause et de reprise ne s’envoient plus', () => {
    const courriels = lire('services/email.service.js');
    expect(courriels).not.toMatch(/sendSubscriptionPaused|sendSubscriptionResumed/);
    expect(courriels).not.toMatch(/kind: 'SUBSCRIPTION_(PAUSED|RESUMED)'/);
  });
});
