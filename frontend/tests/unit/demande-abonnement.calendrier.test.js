/* Le formulaire de demande écrit ce que le calendrier du serveur lui renvoie :
   formules ouvertes ou fermées, période, nombre de distributions. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  readPrefill,
  isClosed,
  selectableType,
  optionLabel,
  offerNotice,
} from '../../src/lib/subscriptionCalendar';

// Formes de GET /subscription-requests/calendar (minuits et fins d'année à Paris).
const ANNUEL_2027 = {
  type: 'ANNUAL', open: true, mode: 'FULL',
  contractStart: '2026-12-31T23:00:00.000Z', contractEnd: '2027-12-31T22:59:59.999Z', deliveredWeeks: 49,
};
const PRORATA_2027 = {
  type: 'ANNUAL', open: true, mode: 'PRORATA',
  contractStart: '2027-04-06T22:00:00.000Z', contractEnd: '2027-12-31T22:59:59.999Z', deliveredWeeks: 34,
};
const DECOUVERTE_2026 = {
  type: 'DISCOVERY', open: true, mode: 'FULL',
  contractStart: '2026-09-30T22:00:00.000Z', contractEnd: '2026-12-31T22:59:59.999Z', deliveredWeeks: 12,
};
const DECOUVERTE_FERMEE = { type: 'DISCOVERY', open: false, opensAt: '2027-08-31T22:00:00.000Z' };
const ANNUEL_FERME = { type: 'ANNUAL', open: false, opensAt: '2026-11-30T23:00:00.000Z' };

const params = (query) => new URLSearchParams(query);

describe('Pré-remplissage par le lien de renouvellement', () => {
  it('reprend la taille et la modalité du lien, jamais le tarif', () => {
    expect(readPrefill(params('type=ANNUAL&size=LARGE&pricing=SOLIDARITY&payment=4&method=CHEQUE'))).toEqual({
      type: 'ANNUAL', basketSize: 'LARGE', paymentType: '4', paymentMethod: 'CHEQUE',
    });
  });

  it('laisse la modalité à choisir quand le lien n\'en porte pas', () => {
    expect(readPrefill(params('type=ANNUAL&size=SMALL&pricing=NORMAL'))).toMatchObject({ paymentType: '', paymentMethod: '' });
  });

  it('ignore les valeurs inconnues', () => {
    expect(readPrefill(params('type=MENSUEL&size=XL&pricing=GRATUIT&payment=3&method=CASH'))).toEqual({
      type: 'ANNUAL', basketSize: 'SMALL', paymentType: '', paymentMethod: '',
    });
  });
});

describe('Formules proposées selon le calendrier', () => {
  it('rend la Découverte sélectionnable en septembre', () => {
    const offres = { ANNUAL: PRORATA_2027, DISCOVERY: DECOUVERTE_2026 };

    expect(isClosed(offres, 'DISCOVERY')).toBe(false);
    expect(optionLabel('DISCOVERY', DECOUVERTE_2026)).toBe('Abonnement Découverte (3 mois)');
    expect(offerNotice(DECOUVERTE_2026)).toBe('Du 1er octobre au 31 décembre 2026.');
  });

  it('grise la Découverte hors de septembre avec sa prochaine ouverture', () => {
    const offres = { ANNUAL: ANNUEL_2027, DISCOVERY: DECOUVERTE_FERMEE };

    expect(isClosed(offres, 'DISCOVERY')).toBe(true);
    expect(optionLabel('DISCOVERY', DECOUVERTE_FERMEE))
      .toBe('Abonnement Découverte (3 mois) — inscriptions du 1er au 30 septembre 2027');
  });

  it('bascule sur l\'annuel quand le lien demande une Découverte fermée', () => {
    expect(selectableType('DISCOVERY', { ANNUAL: ANNUEL_2027, DISCOVERY: DECOUVERTE_FERMEE })).toBe('ANNUAL');
  });

  it('garde la formule demandée tant que le calendrier n\'est pas lu', () => {
    expect(selectableType('DISCOVERY', null)).toBe('DISCOVERY');
    expect(isClosed(null, 'DISCOVERY')).toBe(false);
  });

  it('annonce la saison suivante en décembre', () => {
    expect(offerNotice(ANNUEL_2027)).toBe('Saison 2027, du 1er janvier au 31 décembre.');
  });

  it('annonce un prorata en cours d\'année', () => {
    expect(offerNotice(PRORATA_2027))
      .toBe('Adhésion en cours d\'année : 34 distributions jusqu\'au 31 décembre 2027, au prix proratisé.');
    expect(offerNotice({ ...PRORATA_2027, deliveredWeeks: 1 })).toContain(': 1 distribution jusqu');
  });

  it('dit quand rouvre l\'annuel s\'il ne reste aucune distribution', () => {
    const offres = { ANNUAL: ANNUEL_FERME, DISCOVERY: DECOUVERTE_FERMEE };

    expect(selectableType('ANNUAL', offres)).toBe('ANNUAL');
    expect(isClosed(offres, 'ANNUAL')).toBe(true);
    expect(optionLabel('ANNUAL', ANNUEL_FERME)).toBe('Abonnement annuel — ouverture le 1er décembre 2026');
    expect(offerNotice(ANNUEL_FERME)).toContain('ouvrent le 1er décembre 2026');
  });

  it('n\'annonce rien sans calendrier', () => {
    expect(offerNotice(null)).toBeNull();
    expect(optionLabel('ANNUAL', undefined)).toBe('Abonnement annuel');
  });
});

describe('Formulaire de demande', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../../src/app/demande-abonnement/page.js', import.meta.url)),
    'utf8'
  );

  it('ne grise plus la Découverte en dur', () => {
    expect(source.replace('Virement bientôt disponible', '')).not.toMatch(/bientôt disponible/i);
    expect(source).not.toMatch(/value="DISCOVERY"/);
  });

  it('lit ses prix dans le calendrier et non dans la grille du jour', () => {
    expect(source).toContain('getCalendar');
    expect(source).not.toContain('getPricing');
  });
});
