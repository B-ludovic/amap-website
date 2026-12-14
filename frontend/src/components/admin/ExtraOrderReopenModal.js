'use client';

/* Renvoi en correction d'un contrat signé, avec le mot de passe de la session,
   comme l'annulation : le journal garde la trace, réussie comme refusée. */

import { useState } from 'react';
import AdminModal from './AdminModal';
import api from '../../lib/api';
import { euroCents } from '../../lib/extraContractSeasons';

export default function ExtraOrderReopenModal({ seasonId, order, onClose, onReopened }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const renvoyer = async () => {
    setError('');
    setBusy(true);
    try {
      const response = await api.extraContractSeasons.reopenOrder(seasonId, order.id, password);
      onReopened(response.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal title="Renvoyer ce contrat en correction ?" width="520px" onClose={onClose}>
      <dl className="def-list admin-sub-follow">
        <div className="def-row">
          <dt className="def-label">Contrat</dt>
          <dd className="def-value">{order.number} · {euroCents(order.totalCents)}</dd>
        </div>
        <div className="def-row">
          <dt className="def-label">Adhérent</dt>
          <dd className="def-value">{order.user.firstName} {order.user.lastName}</dd>
        </div>
      </dl>

      <p className="admin-cheques-preview">
        L’adhérent retrouve son contrat dans son espace, avec ses quantités, pour le modifier et le signer
        à nouveau, au prix du jour. Il garde son numéro. Ses règlements attendus sont supprimés : ils seront
        recréés à la nouvelle signature. L’adhérent est prévenu par email. D’ici là, le contrat n’est plus
        validé : il ne compte pas dans le récapitulatif de la ferme.
      </p>

      <div className="admin-cheques-field">
        <label className="admin-field-label" htmlFor="extra-order-reopen-password">
          Votre mot de passe
        </label>
        <input
          id="extra-order-reopen-password"
          type="password"
          className="admin-input"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && password && !busy) renvoyer();
          }}
        />
      </div>

      {error && <p className="admin-cheques-alert">{error}</p>}

      <div className="admin-modal-actions">
        <button type="button" className="admin-btn-primary" onClick={renvoyer} disabled={busy || !password}>
          {busy ? 'Renvoi…' : 'Renvoyer en correction'}
        </button>
        <button type="button" className="admin-btn-ghost" onClick={onClose} disabled={busy}>
          Garder le contrat
        </button>
      </div>
    </AdminModal>
  );
}
