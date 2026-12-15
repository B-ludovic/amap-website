'use client';

import { useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';
import { dayMonthYearLong, inputDate } from '../../lib/format';

// Ajout sans date ; déplacement d'une date existante, commandée ou non.
export default function ExtraSeasonDateModal({ season, date, onClose }) {
  const [day, setDay] = useState(date ? inputDate(date.date) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = date
        ? await api.extraContractSeasons.updateDate(season.id, date.id, day)
        : await api.extraContractSeasons.addDate(season.id, day);
      onClose(true, response.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal
      title={date ? `Déplacer la livraison du ${dayMonthYearLong(date.date)}` : 'Ajouter une date de livraison'}
      width="520px"
      onClose={() => onClose(false)}
      isDirty={day !== (date ? inputDate(date.date) : '')}
    >
      <form onSubmit={submit}>
        <div className="admin-form">
          <div className="admin-form-field">
            <label htmlFor="season-date" className="admin-field-label">Jour de livraison *</label>
            <input
              id="season-date"
              type="date"
              className="admin-input admin-input-mono"
              value={day}
              onChange={(event) => setDay(event.target.value)}
              aria-describedby={date?.ordered ? 'season-date-hint' : undefined}
            />
            {date?.ordered && (
              <p id="season-date-hint" className="admin-field-hint">
                Des commandes portent sur cette date : elles suivent le déplacement. Les adhérents
                dont le contrat est validé ou en correction reçoivent aussitôt un email avec la nouvelle date.
              </p>
            )}
          </div>

          {error && (
            <div className="form-alert">
              <span className="form-alert-dot" />
              <span className="form-alert-text">{error}</span>
            </div>
          )}
        </div>

        <div className="admin-modal-actions">
          <button type="submit" className="admin-btn-primary" disabled={busy || !day}>
            {busy ? 'Enregistrement…' : date ? 'Déplacer' : 'Ajouter'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => onClose(false)} disabled={busy}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
