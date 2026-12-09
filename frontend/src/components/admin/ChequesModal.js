'use client';

/* Remise des chèques, ou échéancier des virements.

   Pour les chèques, c'est l'écran de la permanence : l'adhérent tend une
   enveloppe, on saisit ce qu'elle contient. Pour les virements, on pose le
   nombre d'échéances : chacune naît attendue. Dans les deux cas le nombre
   suffit, le serveur en déduit les montants depuis le prix du contrat et les
   échéances depuis le calendrier de saison imprimé sur le contrat.

   C'est aussi cette action qui active le contrat. Elle remplace l'ancien
   « Activer », qui basculait le statut sans qu'aucun règlement ne soit
   enregistré en face : on pouvait livrer un panier par semaine à quelqu'un dont
   la base ne savait rien du paiement. */

import { useState } from 'react';
import AdminModal from './AdminModal';
import { useModal } from '../../contexts/ModalContext';
import api from '../../lib/api';
import { inputDate, euro } from '../../lib/format';

const MODALITES = ['1', '2', '4'];

const MOYENS = {
  CHEQUE: {
    title: 'Chèques reçus',
    question: 'Combien de chèques l’enveloppe contient-elle ?',
    mot: ['chèque', 'chèques'],
    submit: 'Enregistrer la remise'
  },
  TRANSFER: {
    title: 'Échéancier de virements',
    question: 'En combien de virements ?',
    mot: ['virement', 'virements'],
    submit: 'Enregistrer l’échéancier'
  }
};

export default function ChequesModal({ subscription, method = 'CHEQUE', initialPaymentType = '', onClose, onRecorded }) {
  const moyen = MOYENS[method];
  const virements = method === 'TRANSFER';
  const { showError } = useModal();

  // Le nombre demandé par l'adhérent, quand l'équipe garde son moyen.
  const [paymentType, setPaymentType] = useState(initialPaymentType);
  const [receivedAt, setReceivedAt] = useState(inputDate(new Date()));
  const [checkNumbers, setCheckNumbers] = useState({});
  const [busy, setBusy] = useState(false);

  // Découpage servi avec la fiche (GET /subscriptions/:id), depuis le prix du contrat.
  const ventilation = paymentType ? subscription.installments?.[paymentType] ?? null : null;

  const nombre = paymentType ? Number(paymentType) : 0;

  const enregistrer = async () => {
    setBusy(true);
    try {
      if (virements) {
        await api.subscriptions.recordTransfers(subscription.id, { paymentType });
      } else {
        await api.subscriptions.recordCheques(subscription.id, {
          paymentType,
          receivedAt,
          checkNumbers: Array.from({ length: nombre }, (_, index) => checkNumbers[index] ?? '')
        });
      }
      onRecorded();
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal title={moyen.title} width="560px" onClose={onClose}>
      <div className="admin-sub-identity">
        <span className="admin-sub-identity-ref">{subscription.subscriptionNumber}</span>
        <span className="admin-sub-identity-name">
          {subscription.user?.firstName} {subscription.user?.lastName}
        </span>
      </div>

      <dl className="def-list admin-sub-follow">
        <div className="def-row">
          <dt className="def-label">Montant du contrat</dt>
          <dd className="def-value">{euro(subscription.price)}</dd>
        </div>
      </dl>

      <div className="admin-cheques-field">
        <span className="admin-field-label">{moyen.question}</span>
        <div className="admin-cheques-choice">
          {MODALITES.map((value) => (
            <button
              key={value}
              type="button"
              className={`admin-cheques-choice-btn ${paymentType === value ? 'is-active' : ''}`}
              aria-pressed={paymentType === value}
              onClick={() => setPaymentType(value)}
            >
              {value} {value === '1' ? moyen.mot[0] : moyen.mot[1]}
            </button>
          ))}
        </div>

        {/* Pour les chèques, la phrase est celle imprimée sur le contrat, mot pour
            mot : c'est ce que l'adhérent a signé et ce qu'il doit y avoir dans
            l'enveloppe. */}
        {ventilation && (
          <p className="admin-cheques-preview">{virements ? ventilation.transferText : ventilation.text}</p>
        )}
      </div>

      {virements && (
        <p className="admin-cheques-preview">
          Libellé à indiquer sur chaque virement : <strong>{subscription.subscriptionNumber}</strong>.
          L&apos;IBAN de la ferme se remet à l&apos;adhérent en dehors du site.
        </p>
      )}

      {!virements && (
        <div className="admin-cheques-field">
          <label className="admin-field-label" htmlFor="cheques-received-at">Date de remise</label>
          <input
            id="cheques-received-at"
            type="date"
            className="admin-input"
            value={receivedAt}
            max={inputDate(new Date())}
            onChange={(event) => setReceivedAt(event.target.value)}
          />
        </div>
      )}

      {!virements && nombre > 0 && (
        <div className="admin-cheques-field">
          <span className="admin-field-label">Numéros des chèques — facultatif</span>
          <div className="admin-cheques-numbers">
            {Array.from({ length: nombre }, (_, index) => (
              <input
                key={index}
                type="text"
                inputMode="numeric"
                className="admin-input"
                maxLength={20}
                placeholder={`Chèque ${index + 1}`}
                aria-label={`Numéro du chèque ${index + 1}`}
                value={checkNumbers[index] ?? ''}
                onChange={(event) => setCheckNumbers((prev) => ({ ...prev, [index]: event.target.value }))}
              />
            ))}
          </div>
        </div>
      )}

      {subscription.status === 'PENDING' && (
        <p className="admin-cheques-notice">
          Le contrat passera en <strong>actif</strong> : les paniers seront distribués
          à partir de la prochaine permanence.
        </p>
      )}

      <div className="admin-modal-actions">
        <button
          type="button"
          className="admin-btn-primary"
          onClick={enregistrer}
          disabled={busy || !paymentType}
        >
          {busy ? 'Enregistrement…' : moyen.submit}
        </button>
        <button type="button" className="admin-btn-ghost" onClick={onClose} disabled={busy}>
          Annuler
        </button>
      </div>
    </AdminModal>
  );
}
