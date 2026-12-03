'use client';

import { useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';
import { dayMonthYearLong, euro } from '../../lib/format';

export default function PricingGridRemoveModal({ grid, onClose }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remove = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await api.pricingGrids.delete(grid.id, password);
      onClose(true, response.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal title="Retirer des prix programmés" width="520px" onClose={() => onClose(false)}>
      <form onSubmit={remove}>
        <div className="admin-form">
          <p className="admin-pricing-remove-text">
            Les prix prévus à partir du {dayMonthYearLong(grid.effectiveFrom)} (petit
            panier {euro(grid.smallWeeklyPrice)}, grand panier {euro(grid.largeWeeklyPrice)})
            seront supprimés. Les demandes d&apos;abonnement envoyées à partir de cette date
            prendront les prix précédents.
          </p>

          <div className="admin-form-field">
            <label htmlFor="grid-remove-password" className="admin-field-label">Votre mot de passe *</label>
            <input
              id="grid-remove-password"
              type="password"
              className="admin-input"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          {error && (
            <div className="form-alert">
              <span className="form-alert-dot" />
              <span className="form-alert-text">{error}</span>
            </div>
          )}
        </div>

        <div className="admin-modal-actions">
          <button type="submit" className="admin-btn-danger" disabled={busy || !password}>
            {busy ? 'Retrait…' : 'Retirer ces prix'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => onClose(false)} disabled={busy}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
