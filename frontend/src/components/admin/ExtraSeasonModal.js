'use client';

import { useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';

// Création pour le contrat donné ; modification d'une saison existante, dont le contrat ne change plus.
// La ferme est celle du contrat.
export default function ExtraSeasonModal({ season, contractId = null, onClose }) {
  const [form, setForm] = useState({
    label: season?.label ?? '',
    maxPaymentCount: season?.maxPaymentCount ?? 1,
    chequePayee: season?.chequePayee ?? '',
  });
  const [isDirty, setIsDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setField = (key) => (event) => {
    setForm((previous) => ({ ...previous, [key]: event.target.value }));
    setIsDirty(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const data = { ...form, maxPaymentCount: Number(form.maxPaymentCount) };
    try {
      const response = season
        ? await api.extraContractSeasons.update(season.id, data)
        : await api.extraContractSeasons.create({ contractId, ...data });
      onClose(true, response.message, response.data);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal
      title={season ? `Modifier « ${season.label} »` : 'Nouvelle saison'}
      onClose={() => onClose(false)}
      isDirty={isDirty}
    >
      <form onSubmit={submit}>
        <div className="admin-form">
          <div className="admin-form-field">
            <label htmlFor="season-label" className="admin-field-label">Libellé *</label>
            <input
              id="season-label"
              type="text"
              className="admin-input"
              placeholder="Ex : Contrat épicerie 2027"
              maxLength={120}
              value={form.label}
              onChange={setField('label')}
            />
          </div>

          <div className="admin-form-row extra-season-payments-row">
            <div className="admin-form-field">
              <label htmlFor="season-payments" className="admin-field-label">Règlements, au plus *</label>
              <select
                id="season-payments"
                className="admin-select-full"
                value={form.maxPaymentCount}
                onChange={setField('maxPaymentCount')}
              >
                <option value={1}>En 1 fois</option>
                <option value={2}>En 1 à 2 fois</option>
              </select>
            </div>
            <div className="admin-form-field">
              <label htmlFor="season-payee" className="admin-field-label">Bénéficiaire des règlements *</label>
              <input
                id="season-payee"
                type="text"
                className="admin-input"
                maxLength={120}
                value={form.chequePayee}
                onChange={setField('chequePayee')}
                aria-describedby="season-payee-hint"
              />
              <p id="season-payee-hint" className="admin-field-hint">
                Ordre des chèques et titulaire du compte des virements.
              </p>
            </div>
          </div>

          {error && (
            <div className="form-alert">
              <span className="form-alert-dot" />
              <span className="form-alert-text">{error}</span>
            </div>
          )}
        </div>

        <div className="admin-modal-actions">
          <button type="submit" className="admin-btn-primary" disabled={busy}>
            {busy ? 'Enregistrement…' : season ? 'Enregistrer' : 'Créer la saison en brouillon'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => onClose(false)} disabled={busy}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
