/* Supprimer une fermeture annoncée la dément : la confirmation le dit selon que
   l'annonce est partie ou non, et l'Aide décrit le démenti et le refus des
   livraisons d'autres contrats pendant une fermeture. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), 'utf8').replace(/\s+/g, ' ');
const page = lire('../../src/app/admin/fermetures/page.js');
const aide = lire('../../src/app/admin/aide/page.js');

describe('Écran Fermetures : suppression', () => {
  it('annonce le démenti quand la fermeture a été annoncée, et rien sinon', () => {
    expect(page).toContain('closure.announcedAt ? `Supprimer la fermeture ${periode} ? Elle a été annoncée : les abonnés actifs recevront un démenti par newsletter.`');
    expect(page).toContain(': `Supprimer la fermeture ${periode} ? Elle n\'a pas été annoncée : aucun démenti ne partira.`');
    expect(page).not.toContain('ne recevront pas de démenti');
  });

  it('montre le compte rendu du serveur quand un démenti part', () => {
    expect(page).toContain("showSuccess('Fermeture supprimée', closure.announcedAt ? response.message : 'La période a été retirée du calendrier.');");
  });
});

describe('Aide : carte Fermetures AMAP', () => {
  it('dit le refus des livraisons d’autres contrats et le démenti', () => {
    expect(aide).toContain('De même tant qu’une livraison d’un autre contrat (épicerie, œufs…) y tombe : déplacez-la d’abord, ses adhérents en sont prévenus ; et une date de livraison ne s’ajoute ni ne se déplace dans une fermeture.');
    expect(aide).toContain('Supprimer une fermeture à venir qui a été annoncée envoie un démenti aux abonnés actifs, par le même canal ; celle qui n’a jamais été annoncée se supprime sans rien envoyer.');
    expect(aide).not.toContain('supprimer une fermeture à venir ne prévient personne');
  });
});
