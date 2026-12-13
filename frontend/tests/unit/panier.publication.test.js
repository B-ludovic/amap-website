/* La publication du panier se fait sur l'étal, dans une fenêtre dont la case
   « Prévenir les abonnés par courriel » est cochée par défaut ; la liste ne
   publie plus et ne dit « abonnés prévenus » que si un envoi a eu lieu. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

const fenetre = lire('src/components/admin/BasketPublishModal.js');
const etal = lire('src/app/admin/panier-hebdomadaire/[id]/page.js');
const liste = lire('src/app/admin/panier-hebdomadaire/page.js');
const api = lire('src/lib/api.js');

describe('Fenêtre de publication', () => {
  it('porte les textes validés', () => {
    for (const texte of [
      'title="Publier le panier"',
      'Publier la semaine {basket.weekNumber} : les adhérents le verront sur le site.',
      '<span>Prévenir les abonnés par courriel</span>',
      'Chaque abonné reçoit la liste de sa formule ; ceux d’une formule vide ne reçoivent rien.',
      '> Publier </button>',
      '> Annuler </button>',
      "showSuccess('Panier publié', notify ? 'Les adhérents ont été prévenus.' : 'Le panier est en ligne, sans courriel.');",
    ]) {
      expect(fenetre).toContain(texte);
    }
  });

  it('coche la case par défaut et transmet le choix', () => {
    expect(fenetre).toContain('useState(true)');
    expect(fenetre).toContain('api.weeklyBaskets.publish(basket.id, { notify })');
    expect(api).toContain('publish: async (id, data = {}) => { return fetchAPI(`/weekly-baskets/${id}/publish`, { method: \'POST\', body: data,');
  });

  it('s\'ouvre depuis l\'étal, à la place de la confirmation', () => {
    expect(etal).toContain('onClick={() => setPublishing(true)}');
    expect(etal).toContain('<BasketPublishModal');
    expect(etal).not.toContain('Les adhérents actifs en seront informés par email.');
  });
});

describe('Liste des paniers', () => {
  it('ne publie plus', () => {
    expect(liste).not.toContain('handlePublish');
    expect(liste).not.toContain('admin-btn-link-publish');
  });

  it('ne dit « abonnés prévenus » que si un envoi a eu lieu ou tourne', () => {
    expect(liste).toContain('{basket.isPublished && (basket.notifiedCount > 0 || basket.notifyFailedCount > 0 || basket.notifyingSince) && (');
  });
});
