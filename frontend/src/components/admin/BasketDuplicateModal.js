'use client';

import { useState } from 'react';
import api from '../../lib/api';
import { weekAfter } from '../../lib/basketStall';
import AdminModal from './AdminModal';

export default function BasketDuplicateModal({ basket, onClose, onDuplicated }) {
  const [newDate, setNewDate] = useState(() => weekAfter(basket.distributionDate));
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await api.weeklyBaskets.duplicate(basket.id, { distributionDate: newDate });
      onDuplicated(response.data);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <AdminModal title="Dupliquer le panier" width="560px" onClose={onClose} isDirty={isDirty}>
      <form onSubmit={handleSubmit}>
        <div className="admin-form">
          <p className="admin-basket-modal-lead">
            Les produits, leurs formules et le mot de la semaine sont recopiés dans le panier d’un autre mercredi, en brouillon.
          </p>

          <div className="admin-form-field">
            <label htmlFor="admin-basket-duplicate-date" className="admin-field-label">Nouvelle date *</label>
            <input
              id="admin-basket-duplicate-date"
              type="date"
              className="admin-input admin-input-mono"
              value={newDate}
              aria-describedby="admin-basket-duplicate-hint"
              onChange={(event) => {
                setNewDate(event.target.value);
                setIsDirty(true);
              }}
            />
          </div>
          <p id="admin-basket-duplicate-hint" className="admin-basket-modal-hint">
            Si ce mercredi a déjà un brouillon vide, la copie le remplit, et garde son mot de la semaine s’il en a un.
          </p>

          {error && (
            <div className="form-alert">
              <span className="form-alert-dot" />
              <span className="form-alert-text">{error}</span>
            </div>
          )}
        </div>

        <div className="admin-modal-actions">
          <button type="submit" className="admin-btn-primary" disabled={loading}>
            {loading ? 'Duplication…' : 'Dupliquer'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={onClose} disabled={loading}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
