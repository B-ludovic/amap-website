/* Trésorerie à plusieurs contrats : les règlements légumes et épicerie dans une
   même liste par échéance, chacun avec les libellés de sa fiche ; un filtre par
   contrat que suivent tuiles et liste ; les chèques épicerie attendus à part
   des virements attendus ; la remise des chèques en main, saison par saison. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  STATE_FILTERS,
  contractOptions,
  byMonth,
  filterRows,
  inContract,
  paymentLabel,
  rowState,
  seasonsToRemit,
  totalOf,
  totals,
  treasuryRows,
} from '../../src/lib/treasury.js';

const CONTRAT_EPICERIE = { slug: 'epicerie', label: 'Contrat épicerie' };
const epicerie = { id: 's1', label: 'Épicerie 2027', chequePayee: 'Les Trois Parcelles', contract: CONTRAT_EPICERIE };
const automne = { id: 's2', label: 'Épicerie automne', chequePayee: 'Le Moulin', contract: CONTRAT_EPICERIE };
const oeufs = { id: 's3', label: 'Œufs 2027', chequePayee: 'La Ferme aux Poules', contract: { slug: 'oeufs', label: 'Contrat œufs' } };

const legume = (id, champs) => ({
  id, subscriptionNumber: `2027-00${id}`, member: `Léa ${id}`, amount: 74, method: 'CHEQUE', status: 'RECEIVED',
  dueDate: new Date(2027, 5, 1).toISOString(), checkNumber: null, ...champs,
});

const annexe = (id, champs) => ({
  id, orderId: `o${id}`, orderNumber: `EPI-2027-00${id}`, orderStatus: 'ACCEPTED', member: `Marie ${id}`, amountCents: 7400, method: 'CHEQUE',
  status: 'EXPECTED', dueDate: new Date(2027, 5, 2).toISOString(), atDelivery: true, checkNumber: null, season: epicerie, ...champs,
});

describe('Une seule liste', () => {
  it('range légumes et épicerie par échéance, les légumes d\'abord à échéance égale, montants en euros', () => {
    const rows = treasuryRows(
      [legume('a', { dueDate: new Date(2027, 6, 1).toISOString() }), legume('b', { dueDate: new Date(2027, 5, 2).toISOString() })],
      [annexe('1'), annexe('2', { dueDate: new Date(2027, 4, 20).toISOString(), amountCents: 7330 })],
    );
    expect(rows.map((row) => [row.id, row.contract, row.ref, row.amount])).toEqual([
      ['2', 'epicerie', 'EPI-2027-002', 73.3],
      ['b', 'LEGUMES', '2027-00b', 74],
      ['1', 'epicerie', 'EPI-2027-001', 74],
      ['a', 'LEGUMES', '2027-00a', 74],
    ]);
    expect(rows.find((row) => row.id === '1').href).toBe('/admin/contrats/saisons/s1/commandes');
    expect(rows.find((row) => row.id === 'a').href).toBe('/admin/abonnements');
  });

  it('nomme chaque état comme sa fiche : un chèque épicerie peut être attendu', () => {
    const [chequeAttendu] = treasuryRows([], [annexe('1')]);
    const [virementRecu] = treasuryRows([], [annexe('2', { method: 'TRANSFER', status: 'RECEIVED' })]);
    const [chequeLegumes] = treasuryRows([legume('a')], []);
    expect(rowState(chequeAttendu)).toMatchObject({ label: 'Attendu', tone: 'admin-badge-amber' });
    expect(rowState(virementRecu)).toMatchObject({ label: 'Reçu', tone: 'admin-badge-green' });
    expect(rowState(chequeLegumes).label).toBe('En main');
  });

  it('écrit l\'échéance d\'un règlement épicerie au jour près, la livraison nommée', () => {
    const [premier, second, virement] = treasuryRows([], [
      annexe('1', { checkNumber: '7654321' }),
      annexe('2', { atDelivery: false, dueDate: new Date(2027, 6, 15).toISOString() }),
      annexe('3', { method: 'TRANSFER', dueDate: new Date(2027, 8, 1).toISOString() }),
    ]);
    expect(paymentLabel(premier)).toBe('Chèque n° 7654321 · livraison du 2 juin');
    expect(paymentLabel(second)).toBe('Chèque · 15 juillet');
    expect(paymentLabel(virement)).toBe('Virement · livraison du 1er septembre');
  });
});

describe('Filtres', () => {
  const rows = treasuryRows(
    [legume('a'), legume('b', { method: 'TRANSFER', status: 'EXPECTED' }), legume('c', { status: 'FAILED' })],
    [annexe('1'), annexe('2', { method: 'TRANSFER' }), annexe('3', { status: 'RECEIVED' }), annexe('4', { status: 'REMITTED' })],
  );
  const ids = (state, contract = 'ALL', search = '') => filterRows(inContract(rows, contract), state, search).map((row) => row.id);

  it('proposent les contrats présents, « Tous » en tête, chaque contrat annexe une fois', () => {
    expect(contractOptions(rows)).toEqual([
      { value: 'ALL', label: 'Tous les contrats' },
      { value: 'LEGUMES', label: 'Légumes' },
      { value: 'epicerie', label: 'Contrat épicerie' },
    ]);
    expect(ids('ALL', 'LEGUMES')).toEqual(['a', 'b', 'c']);
    expect(ids('ALL', 'epicerie')).toEqual(['1', '2', '3', '4']);

    const avecOeufs = treasuryRows([], [annexe('5'), annexe('6', { season: oeufs })]);
    expect(contractOptions(avecOeufs).map((c) => c.value)).toEqual(['ALL', 'LEGUMES', 'epicerie', 'oeufs']);
    expect(inContract(avecOeufs, 'oeufs').map((row) => row.id)).toEqual(['6']);
  });

  it('séparent chèques attendus et virements attendus', () => {
    expect(STATE_FILTERS.map((f) => f.label)).toEqual([
      'À traiter', 'Chèques attendus', 'Chèques en main', 'Chèques remis à la ferme', 'Virements attendus',
      'Virements reçus', 'Rejetés ou manquants', 'Rendus ou annulés', 'Tous',
    ]);
    expect(ids('CHEQUE_EXPECTED')).toEqual(['1']);
    expect(ids('EXPECTED')).toEqual(['b', '2']);
  });

  it('gardent « À traiter » aux chèques en main et aux rejets, des deux contrats', () => {
    expect(ids('TODO')).toEqual(['a', 'c', '3']);
    expect(ids('RECEIVED', 'epicerie')).toEqual(['3']);
  });

  it('cherchent aussi le numéro EPI-', () => {
    expect(ids('ALL', 'ALL', 'epi-2027-003')).toEqual(['3']);
    expect(ids('ALL', 'ALL', 'léa')).toEqual(['a', 'b', 'c']);
  });
});

describe('Tuiles et mois', () => {
  it('comptent par moyen et par état les seules lignes du contrat choisi', () => {
    const rows = treasuryRows([legume('a'), legume('b', { method: 'TRANSFER', status: 'EXPECTED', amount: 50 })], [annexe('1'), annexe('2', { status: 'RECEIVED' })]);
    expect(totals(inContract(rows, 'ALL'))).toEqual({
      CHEQUE: { RECEIVED: { count: 2, amount: 148 }, EXPECTED: { count: 1, amount: 74 } },
      TRANSFER: { EXPECTED: { count: 1, amount: 50 } },
    });
    expect(totals(inContract(rows, 'epicerie')).CHEQUE.RECEIVED).toEqual({ count: 1, amount: 74 });
    expect(totalOf(rows)).toBe(272);
  });

  it('groupent par mois d\'échéance', () => {
    const rows = treasuryRows([legume('a')], [annexe('2', { atDelivery: false, dueDate: new Date(2027, 6, 15).toISOString() }), annexe('1')]);
    expect(byMonth(rows).map((groupe) => [groupe.label, groupe.rows.map((row) => row.id)])).toEqual([
      ['juin 2027', ['a', '1']],
      ['juillet 2027', ['2']],
    ]);
  });
});

describe('Remise à la ferme', () => {
  it('regroupe par saison les seuls chèques épicerie en main', () => {
    const rows = treasuryRows([legume('a')], [
      annexe('1', { status: 'RECEIVED' }),
      annexe('2', { status: 'RECEIVED', amountCents: 7330 }),
      annexe('3', { status: 'RECEIVED', method: 'TRANSFER' }),
      annexe('4'),
      annexe('5', { status: 'RECEIVED', season: automne, amountCents: 1000 }),
    ]);
    expect(seasonsToRemit(rows)).toEqual([
      { season: epicerie, count: 2, amount: 147.3 },
      { season: automne, count: 1, amount: 10 },
    ]);
  });

  it('laisse le chèque en main d\'un contrat annulé à la décision de l\'équipe, comme le serveur', () => {
    const rows = treasuryRows([], [
      annexe('1', { status: 'RECEIVED' }),
      annexe('2', { status: 'RECEIVED', orderStatus: 'CANCELLED' }),
    ]);
    expect(seasonsToRemit(rows)).toEqual([{ season: epicerie, count: 1, amount: 74 }]);
    expect(filterRows(rows, 'TODO', '').map((row) => row.id)).toEqual(['1', '2']);
  });
});

describe('Règlement annulé avec son contrat', () => {
  it('se dit « Annulé », chèque comme virement, et entre dans « Rendus ou annulés »', () => {
    const rows = treasuryRows([], [
      annexe('1', { status: 'CANCELLED', orderStatus: 'CANCELLED' }),
      annexe('2', { status: 'CANCELLED', orderStatus: 'CANCELLED', method: 'TRANSFER' }),
      annexe('3', { status: 'RETURNED' }),
      annexe('4'),
    ]);
    expect(rows.slice(0, 2).map((row) => rowState(row).label)).toEqual(['Annulé', 'Annulé']);
    expect(filterRows(rows, 'RETURNED', '').map((row) => row.id)).toEqual(['1', '2', '3']);
    expect(filterRows(rows, 'TODO', '')).toEqual([]);
    expect(filterRows(rows, 'CHEQUE_EXPECTED', '').map((row) => row.id)).toEqual(['4']);
  });
});

describe('Page', () => {
  const page = readFileSync(new URL('../../src/app/admin/tresorerie/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');

  it('charge les deux contrats et ouvre sur « Tous » et « À traiter »', () => {
    expect(page).toContain('api.subscriptions.getTreasuryCheques(), api.extraContractSeasons.getPayments(),');
    expect(page).toContain("useState('ALL')");
    expect(page).toContain("useState('TODO')");
  });

  it('montre la tuile des chèques attendus et la remise hors « Légumes »', () => {
    expect(page).toContain("const avecAttendus = contract !== 'LEGUMES';");
    expect(page).toContain("contract === 'LEGUMES' ? [] : seasonsToRemit(duContrat)");
    expect(page).toContain("<span className=\"admin-treasury-tile-label\">Chèques attendus</span>");
    expect(page).toContain("plural(chequesAttendus.count, 'chèque à recevoir', 'chèques à recevoir')");
  });

  it('remet une saison avec les textes validés', () => {
    expect(page).toContain("{remise.season.label} · ordre « {remise.season.chequePayee} »");
    expect(page).toContain('Remis à la ferme ({remise.count})');
    expect(page).toContain("`${count} ${plural(count, 'chèque', 'chèques')} de la saison ${season.label}, pour ${euro(amount)}, ${plural(count, 'sera marqué remis', 'seront marqués remis')} à la ferme.`");
    expect(page).toContain("showSuccess('Remise enregistrée', `${remisCount} ${plural(remisCount, 'chèque remis', 'chèques remis')} à la ferme.`);");
    expect(page).toContain('await api.extraContractSeasons.remitCheques(season.id);');
  });

  it('annonce la commande épicerie acceptée dans la page vide', () => {
    expect(page).toContain('sera saisi sur un abonnement, ou qu’une commande épicerie sera acceptée.');
  });
});
