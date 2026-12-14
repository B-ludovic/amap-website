/* Commandes d'une saison vues par l'équipe : les contrats validés d'abord, un
   compteur par filtre, le détail de chaque commande rangé par livraison avec
   son total, le pointage des règlements, chaque contrat validé dit payé ou en
   attente de paiement, son annulation et son renvoi en correction. Une
   commande d'avant la signature ne se décide plus : elle se lit sous « Toutes ». */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ORDER_FILTERS,
  ORDER_STATUS,
  filterOrders,
  orderCounts,
  orderPayment,
  orderStatusLine,
} from '../../src/lib/extraContractSeasons.js';
import {
  addMonths,
  correctionTargets,
  linesByDate,
  nextPaymentState,
  paymentLine,
  paymentState,
} from '../../src/lib/extraContractOrder.js';

const commandes = [
  { id: 'a', status: 'PENDING' },
  { id: 'b', status: 'ACCEPTED' },
  { id: 'c', status: 'PENDING' },
  { id: 'd', status: 'WITHDRAWN' },
];

describe('Filtres de la liste', () => {
  const page = readFileSync(new URL('../../src/app/admin/contrats/saisons/[id]/commandes/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');

  it('nomment les contrats validés à la signature, sans onglet pour les commandes d\'avant', () => {
    expect(ORDER_FILTERS.map((filtre) => filtre.key)).toEqual(['ACCEPTED', 'REOPENED', 'CANCELLED', 'ALL']);
    expect(ORDER_FILTERS.map((filtre) => filtre.label)).toEqual(['Validées', 'En correction', 'Annulées', 'Toutes']);
    expect(ORDER_STATUS.ACCEPTED.label).toBe('Validée');
    expect(ORDER_STATUS.CANCELLED.label).toBe('Annulée');
  });

  it('une commande d\'avant la signature garde son badge sous « Toutes »', () => {
    expect(ORDER_STATUS.PENDING).toEqual({ label: 'En attente', tone: 'admin-badge-amber' });
    expect(ORDER_STATUS.REJECTED).toEqual({ label: 'Refusée', tone: 'admin-badge-red' });
    expect(ORDER_STATUS.WITHDRAWN).toEqual({ label: 'Retirée', tone: '' });
  });

  it('ouvrent sur les contrats validés', () => {
    expect(page).toContain("const [filter, setFilter] = useState('ACCEPTED');");
  });

  it('gardent l\'ordre reçu, et « Toutes » rend tout', () => {
    expect(filterOrders(commandes, 'ACCEPTED').map((c) => c.id)).toEqual(['b']);
    expect(filterOrders(commandes, 'CANCELLED')).toEqual([]);
    expect(filterOrders(commandes, 'ALL')).toBe(commandes);
  });

  it('comptent chaque filtre, zéro compris ; « Toutes » compte aussi les commandes d\'avant la signature', () => {
    expect(orderCounts(commandes)).toEqual({ ACCEPTED: 1, REOPENED: 0, CANCELLED: 0, ALL: 4 });
    expect(orderCounts([])).toEqual({ ACCEPTED: 0, REOPENED: 0, CANCELLED: 0, ALL: 0 });
  });

  it('chaque ligne s\'ouvre par « Voir », sans décision ni livraison passée à signaler', () => {
    expect(page).toContain('onClick={() => setSelectedId(order.id)}> Voir <span className="sr-only">');
    expect(page).not.toMatch(/Traiter|Livraison passée|pastDelivery|s’accepte|s&apos;accepte/);
    expect(page).toContain('Chaque contrat est validé à la signature de l&apos;adhérent, avec son numéro et ses règlements : pointez-les à leur réception. </p>');
  });

  it('la fiche ne décide plus : ni Accepter, ni Refuser, ni date du 2e règlement ; la note interne d\'une commande ancienne se lit', () => {
    const fiche = readFileSync(new URL('../../src/components/admin/ExtraOrderModal.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    expect(fiche).not.toMatch(/Accepter|Refuser|acceptOrder|rejectOrder|textarea|Date du 2e règlement|pastDelivery/);
    expect(fiche).toContain('{order.adminNotes && ( <div className="admin-order-block"> <span className="admin-field-label">Note interne</span> <p className="admin-order-notes">{order.adminNotes}</p>');
  });
});

describe('Payée ou en attente de paiement, d\'après le serveur', () => {
  // Midi à Paris : le même jour quel que soit le fuseau de la machine.
  const validee = (paid) => ({ status: 'ACCEPTED', paid, processedAt: '2026-12-13T11:00:00.000Z' });

  it('badge de la liste : « Payée » en vert, « En attente de paiement » en ambre, rien hors d\'un contrat validé', () => {
    expect(orderPayment(validee(true))).toMatchObject({ label: 'Payée', tone: 'admin-badge-green' });
    expect(orderPayment(validee(false))).toMatchObject({ label: 'En attente de paiement', tone: 'admin-badge-amber' });
    for (const status of ['PENDING', 'REJECTED', 'WITHDRAWN', 'CANCELLED', 'REOPENED']) {
      expect(orderPayment({ status, paid: true })).toBeNull();
    }
  });

  it('la liste pose le badge après « Validée », la fiche le dit dans « Statut »', () => {
    const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
    expect(lire('src/app/admin/contrats/saisons/[id]/commandes/page.js'))
      .toContain('<span className={`admin-badge ${status.tone}`}>{status.label}</span> {payment && <span className={`admin-badge ${payment.tone}`}>{payment.label}</span>}');
    expect(lire('src/components/admin/ExtraOrderModal.js'))
      .toContain('<span className="admin-field-label">Statut</span> <div className="admin-fact-value">{orderStatusLine(order)}</div>');
  });

  it('fait « Statut » de la fiche', () => {
    expect(orderStatusLine(validee(false))).toBe('Validée le 13 déc. 2026, en attente de paiement');
    expect(orderStatusLine(validee(true))).toBe('Validée le 13 déc. 2026, payée');
    expect(orderStatusLine({ status: 'REJECTED', processedAt: '2026-12-13T11:00:00.000Z' })).toBe('Refusée le 13 déc. 2026');
    expect(orderStatusLine({ status: 'PENDING', processedAt: null })).toBe('En attente');
  });
});

describe('Détail d\'une commande par livraison', () => {
  const ligne = (productId, date, quantity, unitPriceCents) => ({ productId, date, quantity, unitPriceCents, label: productId });

  it('regroupe les lignes d\'une même date, dans l\'ordre reçu, avec le total de chaque livraison', () => {
    const juin = '2027-06-01T22:00:00.000Z';
    const septembre = '2027-08-31T22:00:00.000Z';
    const livraisons = linesByDate([
      ligne('confiture', juin, 2, 450),
      ligne('miel', juin, 1, 900),
      ligne('confiture', septembre, 3, 450),
    ]);

    expect(livraisons).toEqual([
      { date: juin, lines: [ligne('confiture', juin, 2, 450), ligne('miel', juin, 1, 900)], totalCents: 1800 },
      { date: septembre, lines: [ligne('confiture', septembre, 3, 450)], totalCents: 1350 },
    ]);
  });

  it('ne rend rien pour une commande sans ligne', () => {
    expect(linesByDate([])).toEqual([]);
  });
});

describe('Mois ajoutés, comme le serveur', () => {
  it('même quantième, ramené au dernier jour du mois, année suivante comprise', () => {
    expect(addMonths('2027-06-02', 1)).toBe('2027-07-02');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-11-30', 2)).toBe('2028-01-30');
  });
});

describe('Règlements d\'une commande acceptée', () => {
  it('disent le moyen et l\'échéance : la livraison pour le 1er, sa date pour le 2e', () => {
    expect(paymentLine('CHEQUE', { atDelivery: true, dueDate: new Date(2027, 5, 2) })).toBe('chèque · livraison du 2 juin 2027');
    expect(paymentLine('CHEQUE', { atDelivery: false, dueDate: new Date(2027, 6, 15) })).toBe('chèque · 15 juillet 2027');
    expect(paymentLine('TRANSFER', { atDelivery: true, dueDate: new Date(2027, 8, 1) })).toBe('virement · livraison du 1er septembre 2027');
  });

  it('nomment les états du chèque et du virement', () => {
    const libelles = (method, statuts) => statuts.map((status) => paymentState(method, status).label);
    expect(libelles('CHEQUE', ['EXPECTED', 'RECEIVED', 'REMITTED', 'FAILED', 'RETURNED']))
      .toEqual(['Attendu', 'En main', 'Remis à la ferme', 'Rejeté', 'Rendu']);
    expect(libelles('TRANSFER', ['EXPECTED', 'RECEIVED', 'FAILED', 'RETURNED']))
      .toEqual(['Attendu', 'Reçu', 'Manquant', 'Annulé']);
    expect(paymentState(undefined, 'RECEIVED').label).toBe('En main');
  });

  it('n\'avancent d\'un clic que d\'un pas : chèque attendu, puis en main ; virement attendu', () => {
    const pas = (method, status) => nextPaymentState(method, status)?.label ?? null;
    expect(['EXPECTED', 'RECEIVED', 'REMITTED', 'FAILED', 'RETURNED'].map((status) => pas('CHEQUE', status)))
      .toEqual(['En main', 'Remis à la ferme', null, null, null]);
    expect(['EXPECTED', 'RECEIVED', 'FAILED', 'RETURNED'].map((status) => pas('TRANSFER', status)))
      .toEqual(['Reçu', null, null, null]);
    expect(nextPaymentState('CHEQUE', 'EXPECTED').value).toBe('RECEIVED');
  });

  it('proposent à la correction tous les autres états, chacun avec ce qu\'il veut dire', () => {
    expect(correctionTargets('CHEQUE', 'EXPECTED').map(({ value, detail }) => [value, detail])).toEqual([
      ['RECEIVED', 'dans la pochette, pas encore remis à la ferme'],
      ['REMITTED', 'la ferme l’encaisse'],
      ['FAILED', 'signalé par la ferme'],
      ['RETURNED', 'restitué à l’adhérent'],
    ]);
    expect(correctionTargets('CHEQUE', 'RECEIVED')[0]).toMatchObject({ value: 'EXPECTED', detail: 'pas encore remis par l’adhérent' });
    expect(correctionTargets('TRANSFER', 'RECEIVED').map(({ value, detail }) => [value, detail])).toEqual([
      ['EXPECTED', 'la ferme ne l’a pas encore signalé'],
      ['FAILED', 'signalé par la ferme'],
      ['RETURNED', 'plus attendu, ou remboursé par la ferme'],
    ]);
    expect(correctionTargets('TRANSFER', 'EXPECTED')[0]).toMatchObject({ value: 'RECEIVED', detail: 'arrivé sur le compte de la ferme' });
  });
});

describe('Contrat annulé par l\'équipe', () => {
  const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const fiche = lire('src/components/admin/ExtraOrderModal.js');
  const fenetre = lire('src/components/admin/ExtraOrderCancelModal.js');

  it('« Statut » donne le jour de l\'annulation, jamais « payée »', () => {
    const annulee = { status: 'CANCELLED', paid: true, processedAt: '2026-12-01T11:00:00.000Z', cancelledAt: '2026-12-14T11:00:00.000Z' };
    expect(orderStatusLine(annulee)).toBe('Annulée le 14 déc. 2026');
  });

  it('un règlement annulé se dit « Annulé », sans pas en avant, et reste corrigeable vers tout autre état', () => {
    expect(paymentState('CHEQUE', 'CANCELLED')).toMatchObject({ label: 'Annulé', tone: '' });
    expect(paymentState('TRANSFER', 'CANCELLED')).toMatchObject({ label: 'Annulé', tone: '' });
    expect(nextPaymentState('CHEQUE', 'CANCELLED')).toBeNull();
    expect(correctionTargets('CHEQUE', 'CANCELLED').map(({ value }) => value)).toEqual(['EXPECTED', 'RECEIVED', 'REMITTED', 'FAILED', 'RETURNED']);
    expect(correctionTargets('TRANSFER', 'CANCELLED').map(({ value }) => value)).toEqual(['EXPECTED', 'RECEIVED', 'FAILED', 'RETURNED']);
  });

  it('la fiche propose l\'annulation sur un contrat validé seulement, et garde ses règlements une fois annulé', () => {
    expect(fiche).toContain("const signed = ['ACCEPTED', 'CANCELLED'].includes(order.status);");
    expect(fiche).toContain('{signed && order.payments.length > 0 && (');
    expect(fiche).toContain("{['ACCEPTED', 'REOPENED'].includes(order.status) && ( <div className=\"admin-modal-actions\">");
    expect(fiche).toContain('onClick={() => setCancelling(true)} disabled={busy}> Annuler le contrat </button>');
    expect(fiche).toContain('Contrat annulé : ses règlements attendus sont annulés ; ceux en main, remis ou reçus se règlent à la main.');
    expect(fiche).toContain("showSuccess('Contrat annulé', message);");
  });

  it('la fenêtre demande le mot de passe et dit ce que devient chaque règlement', () => {
    expect(fenetre).toContain('title="Annuler ce contrat ?"');
    expect(fenetre).toContain('<dt className="def-label">Contrat</dt> <dd className="def-value">{order.number} · {euroCents(order.totalCents)}</dd>');
    expect(fenetre).toContain('<dt className="def-label">Adhérent</dt> <dd className="def-value">{order.user.firstName} {order.user.lastName}</dd>');
    expect(fenetre).toContain('Ses règlements attendus passent « Annulé ». Ceux déjà en main, remis à la ferme ou reçus restent tels quels : leur sort se règle à la main, depuis « Corriger ». L’adhérent est prévenu par email, sans motif ; son accord pour cette saison tombe, il pourra faire une nouvelle demande. L’annulation ne se défait pas.');
    expect(fenetre).toContain('Votre mot de passe');
    expect(fenetre).toContain("{busy ? 'Annulation…' : 'Annuler le contrat'}");
    expect(fenetre).toContain('Garder le contrat');
    expect(fenetre).toContain('disabled={busy || !password}');
  });
});

describe('Contrat renvoyé en correction', () => {
  const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const fiche = lire('src/components/admin/ExtraOrderModal.js');
  const fenetre = lire('src/components/admin/ExtraOrderReopenModal.js');

  it('badge « En correction » en ambre, son filtre, et « Statut » donne le jour du renvoi, jamais « payée »', () => {
    expect(ORDER_STATUS.REOPENED).toEqual({ label: 'En correction', tone: 'admin-badge-amber' });
    const rouverte = { status: 'REOPENED', paid: true, processedAt: '2026-12-01T11:00:00.000Z', reopenedAt: '2026-12-14T11:00:00.000Z' };
    expect(orderStatusLine(rouverte)).toBe('En correction depuis le 14 déc. 2026');
    expect(filterOrders([{ id: 'a', status: 'ACCEPTED' }, rouverte], 'REOPENED')).toEqual([rouverte]);
  });

  it('la fiche propose le renvoi sur un contrat validé seulement ; en correction, elle le dit et garde l\'annulation', () => {
    expect(fiche).toContain("{order.status === 'ACCEPTED' && ( <> <button type=\"button\" className=\"admin-btn-ghost\" onClick={() => api.extraContractSeasons.downloadOrderContract(season.id, order) .catch((error) => showError('Erreur', error.message))} > Télécharger le contrat </button> <button type=\"button\" className=\"admin-btn-ghost\" onClick={() => setReopening(true)} disabled={busy}> Renvoyer en correction </button> </> )}");
    expect(fiche).toContain("{order.status === 'REOPENED' && ( <p className=\"admin-order-pending\"> Contrat renvoyé en correction : l’adhérent le modifie et le signe à nouveau ; ses règlements naîtront à sa signature. </p> )}");
    expect(fiche).toContain("showSuccess('Contrat renvoyé en correction', message);");
  });

  it('la fenêtre demande le mot de passe et dit ce que devient le contrat', () => {
    expect(fenetre).toContain('title="Renvoyer ce contrat en correction ?"');
    expect(fenetre).toContain('<dt className="def-label">Contrat</dt> <dd className="def-value">{order.number} · {euroCents(order.totalCents)}</dd>');
    expect(fenetre).toContain('<dt className="def-label">Adhérent</dt> <dd className="def-value">{order.user.firstName} {order.user.lastName}</dd>');
    expect(fenetre).toContain('L’adhérent retrouve son contrat dans son espace, avec ses quantités, pour le modifier et le signer à nouveau, au prix du jour. Il garde son numéro. Ses règlements attendus sont supprimés : ils seront recréés à la nouvelle signature. L’adhérent est prévenu par email. D’ici là, le contrat n’est plus validé : il ne compte pas dans le récapitulatif de la ferme.');
    expect(fenetre).toContain('Votre mot de passe');
    expect(fenetre).toContain("api.extraContractSeasons.reopenOrder(seasonId, order.id, password)");
    expect(lire('src/lib/api.js')).toContain('reopenOrder: async (id, orderId, password) => fetchAPI(`/extra-contract-seasons/${id}/orders/${orderId}/reopen`, { method: \'POST\', body: { password }, requiresAuth: true, }),');
    expect(fenetre).toContain("{busy ? 'Renvoi…' : 'Renvoyer en correction'}");
    expect(fenetre).toContain('Garder le contrat');
    expect(fenetre).toContain('disabled={busy || !password}');
  });
});

describe('Récapitulatif d\'une saison', () => {
  it('compte les commandes acceptées, sans plus rien dire de celles en attente', () => {
    const page = readFileSync(new URL('../../src/app/admin/contrats/saisons/[id]/recapitulatif/page.js', import.meta.url), 'utf8').replace(/\s+/g, ' ');
    expect(page).toContain("{count(acceptedCount, 'commande acceptée', 'commandes acceptées')}. </p>");
    expect(page).not.toMatch(/pendingCount|en attente non compt/);
  });
});
