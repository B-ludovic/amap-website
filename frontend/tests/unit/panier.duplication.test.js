/* Dupliquer un panier depuis l'étal : une fenêtre demande la date, préremplie au
   mercredi qui suit, puis l'écran ouvre la copie. Textes validés le 13/12/2026. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { weekAfter } from '../../src/lib/basketStall.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

const fenetre = lire('src/components/admin/BasketDuplicateModal.js');
const etal = lire('src/app/admin/panier-hebdomadaire/[id]/page.js');

describe('Le mercredi qui suit', () => {
  it('ajoute une semaine à un panier daté à midi UTC', () => {
    expect(weekAfter('2026-12-23T12:00:00.000Z')).toBe('2026-12-30');
  });

  it('garde le jour d\'un panier daté à minuit UTC, comme ceux de l\'ancien formulaire', () => {
    expect(weekAfter('2026-03-25T00:00:00.000Z')).toBe('2026-04-01');
  });
});

describe('Fenêtre de duplication', () => {
  it('porte les textes validés', () => {
    for (const texte of [
      'title="Dupliquer le panier"',
      'Les produits, leurs formules et le mot de la semaine sont recopiés dans le panier d’un autre mercredi, en brouillon.',
      '>Nouvelle date *</label>',
      'Si ce mercredi a déjà un brouillon vide, la copie le remplit, et garde son mot de la semaine s’il en a un.',
      "{loading ? 'Duplication…' : 'Dupliquer'}",
      '> Annuler </button>',
    ]) {
      expect(fenetre).toContain(texte);
    }
  });

  it('part du mercredi qui suit et envoie la date choisie', () => {
    expect(fenetre).toContain('useState(() => weekAfter(basket.distributionDate))');
    expect(fenetre).toContain('api.weeklyBaskets.duplicate(basket.id, { distributionDate: newDate })');
  });

  it('dit le refus dans la fenêtre, sans la fermer', () => {
    expect(fenetre).toContain('setError(err.message);');
    expect(fenetre).toContain('<span className="form-alert-text">{error}</span>');
  });
});

describe('Sur l\'étal', () => {
  it('ouvre la fenêtre par le bouton « Dupliquer »', () => {
    expect(etal).toContain('onClick={() => setDuplicating(true)}> Dupliquer </button>');
  });

  it('ouvre la copie, avec le message validé', () => {
    expect(etal).toContain("showSuccess('Panier dupliqué', 'Voici la copie, en brouillon : les adhérents ne la voient pas encore.');");
    expect(etal).toContain('router.push(`/admin/panier-hebdomadaire/${copy.id}`);');
  });
});
