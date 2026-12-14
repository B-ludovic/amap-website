'use client';

/* Annulation d'un contrat signé, avec le mot de passe de la session, comme une
   correction de règlement : le journal garde la trace, réussie comme refusée. */

import { useState } from 'react';
import AdminModal from './AdminModal';
import api from '../../lib/api';
import { euroCents } from '../../lib/extraContractSeasons';

export default function ExtraOrderCancelModal({ seasonId, order, onClose, onCancelled }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const annuler = async () => {
    setError('');
    setBusy(true);
    try {
      const response = await api.extraContractSeasons.cancelOrder(seasonId, order.id, password);
      onCancelled(response.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal title="Annuler ce contrat ?" width="520px" onClose={onClose}>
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
        Ses règlements attendus passent « Annulé ». Ceux déjà en main, remis à la ferme ou reçus restent
        tels quels : leur sort se règle à la main, depuis « Corriger ». L’adhérent est prévenu par email,
        sans motif ; son accord pour cette saison tombe, il pourra faire une nouvelle demande.
        L’annulation ne se défait pas.
      </p>

      <div className="admin-cheques-field">
        <label className="admin-field-label" htmlFor="extra-order-cancel-password">
          Votre mot de passe
        </label>
        <input
          id="extra-order-cancel-password"
          type="password"
          className="admin-input"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && password && !busy) annuler();
          }}
        />
      </div>

      {error && <p className="admin-cheques-alert">{error}</p>}

      <div className="admin-modal-actions">
        <button type="button" className="admin-btn-danger" onClick={annuler} disabled={busy || !password}>
          {busy ? 'Annulation…' : 'Annuler le contrat'}
        </button>
        <button type="button" className="admin-btn-ghost" onClick={onClose} disabled={busy}>
          Garder le contrat
        </button>
      </div>
    </AdminModal>
  );
}
