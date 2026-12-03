/* Calendrier des adhésions : quelle formule est ouverte, sur quelle période et
   pour combien de semaines, selon le jour civil de Paris où part la demande. */

import { describe, it, expect } from 'vitest';
import { subscriptionOffer } from '../../src/utils/subscriptionCalendar.js';

const iso = (date) => date.toISOString();

const offre = (type, sentAt, closures) => subscriptionOffer(type, new Date(sentAt), closures);

const fermeture = (debut, fin) => ({ startDate: new Date(debut), endDate: new Date(fin) });

const ETE_2027 = fermeture('2027-08-02', '2027-08-22');
const NOEL_2027 = fermeture('2027-12-20', '2028-01-02');

describe('Annuel demandé en décembre', () => {
  it('vaut pour l\'année suivante, du 1er janvier au 31 décembre, au plein tarif', () => {
    const offer = offre('ANNUAL', '2026-12-03T10:00:00Z');

    expect(offer).toMatchObject({ type: 'ANNUAL', open: true, mode: 'FULL', deliveredWeeks: 49 });
    expect(iso(offer.contractStart)).toBe('2026-12-31T23:00:00.000Z');
    expect(iso(offer.contractEnd)).toBe('2027-12-31T22:59:59.999Z');
  });

  it('bascule à minuit à Paris le 1er décembre, une heure avant UTC', () => {
    expect(offre('ANNUAL', '2026-11-30T23:30:00Z').mode).toBe('FULL');
    expect(offre('ANNUAL', '2026-11-30T22:30:00Z').mode).toBe('PRORATA');
  });

  it('reste au plein tarif jusqu\'au 31 décembre à minuit, heure de Paris', () => {
    expect(offre('ANNUAL', '2026-12-31T22:30:00Z').mode).toBe('FULL');
    expect(offre('ANNUAL', '2026-12-31T23:30:00Z').mode).toBe('PRORATA');
  });

  it('ignore les fermetures : l\'année pleine compte toujours 49 semaines', () => {
    expect(offre('ANNUAL', '2026-12-03T10:00:00Z', [ETE_2027, NOEL_2027]).deliveredWeeks).toBe(49);
  });
});

describe('Annuel en cours d\'année, au prorata', () => {
  it('commence le premier mercredi après le jour d\'envoi et finit le 31 décembre', () => {
    const offer = offre('ANNUAL', '2027-03-09T22:30:00Z');

    expect(offer).toMatchObject({ open: true, mode: 'PRORATA', deliveredWeeks: 43 });
    expect(iso(offer.contractStart)).toBe('2027-03-09T23:00:00.000Z');
    expect(iso(offer.contractEnd)).toBe('2027-12-31T22:59:59.999Z');
  });

  it('envoyée un mercredi, saute à la semaine suivante : le jour se lit à Paris', () => {
    const offer = offre('ANNUAL', '2027-03-09T23:30:00Z');

    expect(iso(offer.contractStart)).toBe('2027-03-16T23:00:00.000Z');
    expect(offer.deliveredWeeks).toBe(42);
  });

  it('pose le début à minuit, heure d\'été comprise', () => {
    const offer = offre('ANNUAL', '2027-07-01T10:00:00Z');

    expect(iso(offer.contractStart)).toBe('2027-07-06T22:00:00.000Z');
    expect(offer.deliveredWeeks).toBe(26);
  });

  it('déduit les mercredis couverts par une fermeture, jusqu\'au 31 décembre seulement', () => {
    expect(offre('ANNUAL', '2027-03-09T23:30:00Z', [ETE_2027, NOEL_2027]).deliveredWeeks).toBe(37);
  });

  it('ne déduit pas une fermeture antérieure au début du contrat', () => {
    const fevrier = fermeture('2027-02-01', '2027-02-07');

    expect(offre('ANNUAL', '2027-03-09T23:30:00Z', [fevrier]).deliveredWeeks).toBe(42);
  });

  it('garde le premier mercredi comme début même s\'il est fermé, sans le compter', () => {
    const offer = offre('ANNUAL', '2027-03-09T23:30:00Z', [fermeture('2027-03-17', '2027-03-17')]);

    expect(iso(offer.contractStart)).toBe('2027-03-16T23:00:00.000Z');
    expect(offer.deliveredWeeks).toBe(41);
  });

  it('en janvier, ne descend sous 49 semaines que si les fermetures de l\'année sont déclarées', () => {
    expect(offre('ANNUAL', '2027-01-20T10:00:00Z').deliveredWeeks).toBe(49);
    expect(offre('ANNUAL', '2027-01-20T10:00:00Z', [ETE_2027]).deliveredWeeks).toBe(46);
  });

  it('ne dépasse jamais le plein tarif', () => {
    expect(offre('ANNUAL', '2027-01-02T10:00:00Z').deliveredWeeks).toBe(49);
  });

  it('fin novembre, compte les mercredis de décembre', () => {
    const offer = offre('ANNUAL', '2026-11-28T10:00:00Z');

    expect(iso(offer.contractStart)).toBe('2026-12-01T23:00:00.000Z');
    expect(offer.deliveredWeeks).toBe(5);
  });

  it('se ferme quand aucun mercredi ne reste ouvert, jusqu\'au 1er décembre', () => {
    const offer = offre('ANNUAL', '2026-11-28T10:00:00Z', [fermeture('2026-12-01', '2026-12-31')]);

    expect(offer).toEqual({ type: 'ANNUAL', open: false, opensAt: new Date('2026-11-30T23:00:00.000Z') });
  });
});

describe('Découverte', () => {
  it('ouverte en septembre, pour une distribution du 1er octobre au 31 décembre', () => {
    const offer = offre('DISCOVERY', '2027-09-15T10:00:00Z');

    expect(offer).toMatchObject({ type: 'DISCOVERY', open: true, mode: 'FULL', deliveredWeeks: 12 });
    expect(iso(offer.contractStart)).toBe('2027-09-30T22:00:00.000Z');
    expect(iso(offer.contractEnd)).toBe('2027-12-31T22:59:59.999Z');
  });

  it.each([
    ['1er septembre, 0 h 30 à Paris', '2027-08-31T22:30:00Z'],
    ['30 septembre, 23 h 30 à Paris', '2027-09-30T21:30:00Z'],
  ])('ouverte le %s', (_cas, sentAt) => {
    expect(offre('DISCOVERY', sentAt).open).toBe(true);
  });

  it.each([
    ['31 août à 23 h 30, annonce l\'ouverture du lendemain', '2027-08-31T21:30:00Z', '2027-08-31T22:00:00.000Z'],
    ['1er octobre à 0 h 30, renvoie à septembre suivant', '2027-09-30T22:30:00Z', '2028-08-31T22:00:00.000Z'],
    ['en décembre, renvoie à septembre suivant', '2026-12-03T10:00:00Z', '2027-08-31T22:00:00.000Z'],
  ])('fermée le %s', (_cas, sentAt, opensAt) => {
    expect(offre('DISCOVERY', sentAt)).toEqual({ type: 'DISCOVERY', open: false, opensAt: new Date(opensAt) });
  });

  it('compte toujours 12 semaines, fermetures comprises', () => {
    expect(offre('DISCOVERY', '2027-09-15T10:00:00Z', [NOEL_2027]).deliveredWeeks).toBe(12);
  });
});

it('refuse une formule inconnue', () => {
  expect(() => offre('MONTHLY', '2027-03-10T10:00:00Z')).toThrow(RangeError);
});
