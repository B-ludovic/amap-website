/* Virements dans les écrans de l'équipe et l'espace adhérent : un échéancier
   s'enregistre depuis la fiche, chaque virement attendu se pointe reçu d'un clic,
   et chaque écran nomme le virement comme tel. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PAYMENT_STATUS, paymentStatus, isTransfer } from '../../src/lib/payments.js';
import { STATE_FILTERS, paymentLabel } from '../../src/lib/treasury.js';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Libellés partagés', () => {
  it('nomme les quatre états d\'un virement', () => {
    expect(Object.fromEntries(Object.entries(PAYMENT_STATUS.TRANSFER).map(([cle, { label }]) => [cle, label]))).toEqual({
      EXPECTED: 'Attendu', RECEIVED: 'Reçu', FAILED: 'Manquant', RETURNED: 'Annulé',
    });
  });

  it('lit le même état selon le moyen', () => {
    expect(paymentStatus({ method: 'TRANSFER', status: 'RECEIVED' }).label).toBe('Reçu');
    expect(paymentStatus({ method: 'CHEQUE', status: 'RECEIVED' }).label).toBe('En main');
    expect(paymentStatus({ status: 'RECEIVED' }).label).toBe('En main');
    expect(isTransfer({ method: 'TRANSFER' })).toBe(true);
  });

  it('remplace les copies locales des libellés de chèque', () => {
    for (const chemin of ['src/app/admin/abonnements/page.js', 'src/app/admin/tresorerie/page.js']) {
      expect(lire(chemin)).not.toContain('const CHEQUE_STATUS');
    }
  });
});

describe('Fiche d\'abonnement', () => {
  const fiche = lire('src/app/admin/abonnements/page.js');
  const modale = lire('src/components/admin/ChequesModal.js');

  it('propose l\'échéancier de virements à côté de la remise des chèques', () => {
    expect(fiche).toContain('onClick={() => setReglementOuvert(\'TRANSFER\')}> Échéancier de virements');
    expect(fiche).toContain('method={reglementOuvert}');
    expect(modale).toContain('await api.subscriptions.recordTransfers(subscription.id, { paymentType });');
    expect(modale).toContain('{virements ? ventilation.transferText : ventilation.text}');
    expect(modale).toContain('Libellé à indiquer sur chaque virement : <strong>{subscription.subscriptionNumber}</strong>.');
  });

  it('pointe un virement attendu « reçu » sans mot de passe', () => {
    expect(fiche).toContain('{isTransfer(cheque) && cheque.status === \'EXPECTED\' && (');
    expect(fiche).toContain('await api.subscriptions.updateCheque(selected.id, virement.id, { status: \'RECEIVED\' });');
  });

  it('ne remet à la ferme que des chèques', () => {
    expect(fiche).toContain('.filter((cheque) => !isTransfer(cheque) && cheque.status === \'RECEIVED\');');
  });

  it('la correction propose les états du virement', () => {
    const correction = lire('src/components/admin/ChequeCorrectionModal.js');
    expect(correction).toContain('{ value: \'EXPECTED\', label: \'Attendu\'');
    expect(correction).toContain('{ value: \'RETURNED\', label: \'Annulé\'');
    expect(correction).toContain('DESTINATIONS[method].filter((d) => d.value !== cheque.status)');
  });

  it('l\'API poste l\'échéancier', () => {
    expect(lire('src/lib/api.js')).toContain('return fetchAPI(`/subscriptions/${id}/transfers`, { method: \'POST\', requiresAuth: true, body: { paymentType }, });');
  });
});

describe('Trésorerie', () => {
  const page = lire('src/app/admin/tresorerie/page.js');

  it('compte les virements attendus et reçus à part', () => {
    expect(page).toContain('const attendus = seau(\'TRANSFER\', \'EXPECTED\');');
    expect(page).toContain('const recus = seau(\'TRANSFER\', \'RECEIVED\');');
    expect(page).toContain('const enMain = seau(\'CHEQUE\', \'RECEIVED\');');
  });

  it('filtre les virements et nomme chaque règlement', () => {
    const filtre = (value) => STATE_FILTERS.find((f) => f.value === value);
    expect(filtre('EXPECTED').label).toBe('Virements attendus');
    expect(filtre('FAILED').label).toBe('Rejetés ou manquants');
    expect(paymentLabel({ contract: 'LEGUMES', method: 'TRANSFER' })).toBe('Virement');
    expect(paymentLabel({ contract: 'LEGUMES', method: 'CHEQUE', checkNumber: '1234567' })).toBe('Chèque n° 1234567');
    expect(paymentLabel({ contract: 'LEGUMES', method: 'CHEQUE', checkNumber: null })).toBe('Chèque');
    expect(page).toContain('{paymentLabel(row)}');
  });
});

describe('Espace adhérent', () => {
  const compte = lire('src/app/compte/page.js');

  it('dit le mois de chaque virement et son arrivée', () => {
    expect(compte).toContain('EXPECTED: (virement) => `virement attendu en ${parisMonthYear(virement.dueDate)}`');
    expect(compte).toContain('RECEIVED: (virement) => `virement de ${parisMonthYear(virement.dueDate)}, reçu par la ferme`');
    expect(compte).toContain('FAILED: () => \'virement manquant — contactez-nous\'');
  });

  it('donne le libellé et compte un virement attendu comme prochaine échéance', () => {
    expect(compte).toContain('Libellé à indiquer sur chaque virement : <strong>{subscription.subscriptionNumber}</strong>.');
    expect(compte).toContain('[\'RECEIVED\', \'REMITTED\', \'EXPECTED\'].includes(cheque.status)');
    expect(compte).toContain('`prochain ${parVirement ? \'virement\' : \'encaissement\'} en ${parisMonthYear(prochaine.dueDate)}`');
  });
});
