/* Formulaire de commande du contrat épicerie : la quantité saisie reste un
   entier de deux chiffres, totaux et lignes ne comptent que les cases de la
   saison lue, la page montre une commande vivante avant tout, saison fermée
   comprise, annonce une commande refusée ou un contrat annulé, nomme le producteur avec son
   adresse, et la carte de /compte mène au formulaire quand une saison est
   ouverte. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  cellKey,
  cellsTotal,
  cleanQuantity,
  orderLines,
  orderPageState,
  quantitiesFromOrder,
  shortDay,
} from '../../src/lib/extraContractOrder.js';
import { deliveryDay } from '../../src/lib/extraContractSeasons.js';
import { REQUEST_NEEDED, cancelledNote, extraContractsView, producerLines, reopenedPageNote } from '../../src/lib/extraContracts.js';

const juin = { id: 'juin', date: new Date(2027, 5, 2) };
const septembre = { id: 'sept', date: new Date(2027, 8, 1) };
const confiture = { id: 'confiture', family: 'Confitures', label: 'Confiture', unitPriceCents: 450 };
const miel = { id: 'miel', family: 'Miels', label: 'Miel', unitPriceCents: 900 };
const saison = { id: 'saison', products: [confiture, miel], dates: [juin, septembre] };

const saisie = {
  [cellKey('confiture', 'juin')]: '2',
  [cellKey('confiture', 'sept')]: '',
  [cellKey('miel', 'sept')]: '1',
  [cellKey('miel', 'retiree')]: '5',
  [cellKey('retire', 'juin')]: '3',
};

describe('Quantité saisie', () => {
  it.each([
    ['3', '3'],
    ['12', '12'],
    ['123', '12'],
    ['-4', '4'],
    ['2,5', '25'],
    ['abc', ''],
    ['', ''],
  ])('« %s » devient « %s »', (texte, attendu) => {
    expect(cleanQuantity(texte)).toBe(attendu);
  });
});

describe('Totaux et lignes envoyées', () => {
  it('additionne par date, par famille et pour le contrat, sans les cases hors saison', () => {
    expect(cellsTotal(saison.products, saison.dates, saisie)).toEqual({ cents: 1800, chosen: 2 });
    expect(cellsTotal(saison.products, [juin], saisie).cents).toBe(900);
    expect(cellsTotal(saison.products, [septembre], saisie).cents).toBe(900);
    expect(cellsTotal([confiture], saison.dates, saisie)).toEqual({ cents: 900, chosen: 1 });
    expect(cellsTotal(saison.products, saison.dates, {})).toEqual({ cents: 0, chosen: 0 });
  });

  it('n\'envoie que les cases remplies de la saison, dans son ordre', () => {
    expect(orderLines(saison, saisie)).toEqual([
      { productId: 'confiture', dateId: 'juin', quantity: 2 },
      { productId: 'miel', dateId: 'sept', quantity: 1 },
    ]);
  });

  it('rouvre le formulaire avec les quantités d\'une commande retirée', () => {
    const commande = { lines: [{ productId: 'miel', dateId: 'sept', quantity: 3 }] };
    expect(quantitiesFromOrder(commande)).toEqual({ [cellKey('miel', 'sept')]: '3' });
  });
});

describe('État de la page', () => {
  const commande = (status) => ({ id: status, status, season: { id: 'saison', label: 'Épicerie 2027' } });
  const base = { season: saison, contract: { contactRequired: false, myOrder: null }, emailVerified: true };
  const avec = (myOrder, champs = {}) => ({ ...base, ...champs, contract: { ...base.contract, myOrder, ...champs.contract } });

  it('formulaire quand rien ne s\'y oppose', () => {
    expect(orderPageState(base)).toEqual({ state: 'FORM' });
  });

  it('saison fermée, contact requis, adresse non confirmée, plus aucune date', () => {
    expect(orderPageState({ ...base, season: null }).state).toBe('CLOSED');
    expect(orderPageState({ ...base, contract: { contactRequired: true } }).state).toBe('CONTACT');
    expect(orderPageState({ ...base, emailVerified: false }).state).toBe('UNVERIFIED');
    expect(orderPageState({ ...base, season: { ...saison, dates: [] } }).state).toBe('NO_DATES');
  });

  it('un contrat signé passe avant tout, même saison fermée', () => {
    const signee = commande('ACCEPTED');
    expect(orderPageState(avec(signee, { contract: { contactRequired: true } }))).toEqual({ state: 'ACCEPTED', order: signee });
    expect(orderPageState(avec(signee, { emailVerified: false })).state).toBe('ACCEPTED');
    expect(orderPageState(avec(signee, { season: null })).state).toBe('ACCEPTED');
  });

  it('une commande d\'avant la signature, en attente, refusée ou retirée, laisse le formulaire vierge', () => {
    for (const status of ['PENDING', 'REJECTED', 'WITHDRAWN']) {
      expect(orderPageState(avec(commande(status)))).toEqual({ state: 'FORM' });
      expect(orderPageState(avec(commande(status), { contract: { contactRequired: true } })).state).toBe('CONTACT');
      expect(orderPageState(avec(commande(status), { season: null })).state).toBe('CLOSED');
    }
  });

  it('saison refusée par le serveur, faute d\'accord : la demande à faire, ou celle qui attend ; contact requis et contrat signé l\'emportent', () => {
    const refusee = { ...base, season: null, requestRequired: true };
    const demande = (status) => ({ ...refusee, contract: { ...base.contract, myRequest: { status } } });

    expect(orderPageState(refusee)).toEqual({ state: 'REQUEST', waiting: false });
    expect(orderPageState(demande('REJECTED'))).toEqual({ state: 'REQUEST', waiting: false });
    expect(orderPageState(demande('PENDING'))).toEqual({ state: 'REQUEST', waiting: true });
    expect(orderPageState(demande('IN_PROGRESS'))).toEqual({ state: 'REQUEST', waiting: true });
    expect(orderPageState({ ...refusee, contract: { contactRequired: true } }).state).toBe('CONTACT');
    expect(orderPageState(avec(commande('ACCEPTED'), { season: null, requestRequired: true })).state).toBe('ACCEPTED');
    expect(orderPageState(avec(commande('PENDING'), { season: null, requestRequired: true }))).toEqual({ state: 'REQUEST', waiting: false });
  });

  it('contrat annulé, accord tombé : la demande à refaire l\'annonce ; une nouvelle demande en attente, non', () => {
    const annulee = { ...commande('CANCELLED'), number: 'EPI-2027-001' };
    const refusee = { ...base, season: null, requestRequired: true };
    const demande = (status) => ({ ...refusee, contract: { ...base.contract, myOrder: annulee, myRequest: { status } } });

    expect(orderPageState(demande('REJECTED'))).toEqual({ state: 'REQUEST', waiting: false, cancelled: annulee });
    expect(orderPageState(demande('PENDING'))).toEqual({ state: 'REQUEST', waiting: true, cancelled: annulee });
    expect(orderPageState({ ...avec(annulee), contract: { ...base.contract, myOrder: annulee, myRequest: { status: 'APPROVED' } } }))
      .toEqual({ state: 'FORM' });
  });

  it('la page fait précéder la demande à faire du contrat annulé', () => {
    const page = readFileSync(new URL('../../src/app/compte/contrats/[slug]/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    expect(page).toContain("{view.waiting ? REQUEST_WAITING : `${view.cancelled ? `${cancelledNote(view.cancelled)} ` : ''}${REQUEST_NEEDED}`}");
    expect(cancelledNote({ number: 'EPI-2027-001' })).toBe('Votre contrat n° EPI-2027-001 a été annulé.');
    expect(`${cancelledNote({ number: 'EPI-2027-001' })} ${REQUEST_NEEDED}`)
      .toBe('Votre contrat n° EPI-2027-001 a été annulé. Ce contrat se remplit une fois votre demande acceptée par l’équipe : faites-la depuis votre compte.');
  });

  it('renvoyé en correction : le formulaire, avec le contrat à reprendre ; sans accord, la demande', () => {
    const rouverte = { ...commande('REOPENED'), number: 'EPI-2027-001' };
    expect(orderPageState(avec(rouverte))).toEqual({ state: 'FORM', reopened: rouverte });
    expect(orderPageState(avec(rouverte, { season: null, requestRequired: true }))).toEqual({ state: 'REQUEST', waiting: false });
  });

  it('la page reprend les quantités, le règlement et les précisions du contrat renvoyé, et le dit sous l\'introduction', () => {
    const page = readFileSync(new URL('../../src/app/compte/contrats/[slug]/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    expect(page).toContain("if (order?.status === 'REOPENED') { setQuantities(quantitiesFromOrder(order)); setPaymentMethod(openMethod(order.paymentMethod)); setPaymentCount(order.paymentCount); setNotes(order.notes ?? ''); } setData(next);");
    expect(page).toContain('{view.reopened && <p className="extra-order-rejected">{reopenedPageNote(view.reopened)}</p>}');
    expect(reopenedPageNote({ number: 'EPI-2027-001' }))
      .toBe('Votre contrat n° EPI-2027-001 vous est renvoyé en correction : vos quantités sont reprises. Modifiez-les, relisez votre contrat, puis signez-le à nouveau ; il garde son numéro et prend les prix du jour.');
  });
});

describe('Dates affichées', () => {
  it('écrit le premier du mois « 1er », en court sur les cases et en long au récapitulatif', () => {
    expect([shortDay(juin.date), shortDay(septembre.date)]).toEqual(['2 juin', '1er sept.']);
    expect(deliveryDay(septembre.date)).toBe('Mercredi 1er septembre 2027');
  });
});

describe('Entrée depuis /compte', () => {
  const contrat = (slug, label, champs = {}) => ({
    slug, label, contactRequired: false, myRequest: null, season: null, ...champs,
  });
  const ouverte = { id: 's1', label: 'Contrat épicerie 2027' };

  it('une saison ouverte ne donne le formulaire qu\'avec l\'accord de l\'équipe, chaque contrat à son adresse', () => {
    const vue = extraContractsView([
      contrat('oeufs', 'Contrat œufs', { season: { id: 's2', label: 'Œufs 2027' }, myRequest: { status: 'APPROVED', createdAt: '2026-12-01' } }),
      contrat('epicerie', 'Contrat épicerie', { season: ouverte, myRequest: { status: 'PENDING', createdAt: '2026-12-01' } }),
    ], 'contact@auxptitspois.test');

    expect(vue.items[0]).toMatchObject({ action: 'ORDER', href: '/compte/contrats/oeufs' });
    expect(vue.items[1]).toEqual({
      slug: 'epicerie',
      label: 'Contrat épicerie',
      availability: 'Commandes ouvertes',
      action: 'WAITING',
      waiting: 'Demande en attente',
      text: 'Contrat épicerie 2027 · Demande envoyée le 1er décembre 2026.',
    });
  });

  it('le contact requis l\'emporte sur une saison ouverte', () => {
    const vue = extraContractsView([contrat('epicerie', 'Contrat épicerie', { season: ouverte, contactRequired: true })], 'x@y.test');
    expect(vue.items[0].action).toBe('CONTACT');
  });
});

describe('Producteur nommé sur le formulaire', () => {
  it('donne le nom, la rue, le code postal avec la ville, puis le courriel', () => {
    const ferme = { name: 'Les Champs du Test', address: '3 chemin du Test', postalCode: '45300', city: 'Testville', email: 'champs@example.invalid' };

    expect(producerLines(ferme)).toEqual(['Les Champs du Test', '3 chemin du Test', '45300 Testville', 'champs@example.invalid']);
  });

  it('saute ce que la fiche ne donne pas, sans ligne vide', () => {
    const ferme = { name: 'Les Champs du Test', address: null, postalCode: null, city: 'Testville', email: 'champs@example.invalid' };

    expect(producerLines(ferme)).toEqual(['Les Champs du Test', 'Testville', 'champs@example.invalid']);
  });
});
