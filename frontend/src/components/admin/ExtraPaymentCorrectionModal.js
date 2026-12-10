'use client';

/* Correction d'un règlement épicerie : même fenêtre que celle des légumes, avec
   le mot de passe de la session. Il établit que la personne devant le clavier
   est celle de la session ; derrière un compte partagé, il ne dit rien de plus. */

import { useState } from 'react';
import AdminModal from './AdminModal';
import api from '../../lib/api';
import { euroCents } from '../../lib/extraContractSeasons';
import { correctionTargets, paymentDue, paymentState } from '../../lib/extraContractOrder';

const TEXTES = {
  CHEQUE: { title: 'Corriger un chèque', nom: 'Chèque', question: 'Où se trouve réellement ce chèque ?' },
  TRANSFER: { title: 'Corriger un virement', nom: 'Virement', question: 'Où en est réellement ce virement ?' },
};

export default function ExtraPaymentCorrectionModal({ seasonId, order, payment, onClose, onCorrected }) {
  const method = order.paymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CHEQUE';
  const textes = TEXTES[method];
  const [status, setStatus] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const corriger = async () => {
    setError('');
    setBusy(true);
    try {
      await api.extraContractSeasons.updateOrderPayment(seasonId, order.id, payment.id, { status, password });
      onCorrected();
    } catch (err) {
      // Le mot de passe reste saisi : une faute de frappe ne fait pas tout reprendre.
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal title={textes.title} width="520px" onClose={onClose}>
      <dl className="def-list admin-sub-follow">
        <div className="def-row">
          <dt className="def-label">{textes.nom}</dt>
          <dd className="def-value">{euroCents(payment.amountCents)} · {paymentDue(payment)}</dd>
        </div>
        <div className="def-row">
          <dt className="def-label">État actuel</dt>
          <dd className="def-value">{paymentState(method, payment.status).label}</dd>
        </div>
      </dl>

      <div className="admin-cheques-field">
        <span className="admin-field-label">{textes.question}</span>
        <div className="admin-cheques-destinations">
          {correctionTargets(method, payment.status).map(({ value, label, detail }) => (
            <button
              key={value}
              type="button"
              className={`admin-cheques-destination ${status === value ? 'is-active' : ''}`}
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
            >
              <span className="admin-cheques-destination-label">{label}</span>
              <span className="admin-cheques-destination-detail">{detail}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="admin-cheques-field">
        <label className="admin-field-label" htmlFor="extra-payment-password">
          Votre mot de passe
        </label>
        <input
          id="extra-payment-password"
          type="password"
          className="admin-input"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && status && password && !busy) corriger();
          }}
        />
        <p className="admin-cheques-preview">
          Une correction modifie ce que l&apos;association déclare détenir. Le journal
          en garde la trace, réussie comme refusée.
        </p>
      </div>

      {error && <p className="admin-cheques-alert">{error}</p>}

      <div className="admin-modal-actions">
        <button
          type="button"
          className="admin-btn-primary"
          onClick={corriger}
          disabled={busy || !status || !password}
        >
          {busy ? 'Enregistrement…' : 'Enregistrer la correction'}
        </button>
        <button type="button" className="admin-btn-ghost" onClick={onClose} disabled={busy}>
          Annuler
        </button>
      </div>
    </AdminModal>
  );
}
