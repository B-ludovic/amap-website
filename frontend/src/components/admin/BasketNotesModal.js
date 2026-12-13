'use client';

import { useState } from 'react';
import api from '../../lib/api';
import { useModal } from '../../contexts/ModalContext';
import AdminModal from './AdminModal';

// « Le mot de la semaine », depuis la liste des paniers comme depuis l'étal.
export default function BasketNotesModal({ basket, onClose, onSaved }) {
  const { showSuccess, showError } = useModal();
  const [draft, setDraft] = useState(basket.notes ?? '');
  const [isDirty, setIsDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await api.weeklyBaskets.update(basket.id, { notes: draft });
      showSuccess('Message enregistré', 'Le message de la semaine a été mis à jour.');
      onSaved();
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal title="Le mot de la semaine" width="560px" onClose={onClose} isDirty={isDirty}>
      <div className="admin-form">
        <div className="admin-form-field">
          <label htmlFor="admin-basket-notes" className="admin-field-label">
            Semaine {basket.weekNumber} — {basket.year}
          </label>
          <textarea
            id="admin-basket-notes"
            className="admin-textarea"
            rows={4}
            placeholder="Le mot de la semaine, pour les adhérents…"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setIsDirty(true);
            }}
          />
        </div>
      </div>

      <div className="admin-modal-actions">
        <button type="button" className="admin-btn-primary" onClick={save} disabled={busy}>
          Enregistrer
        </button>
        <button type="button" className="admin-btn-ghost" onClick={onClose}>
          Annuler
        </button>
      </div>
    </AdminModal>
  );
}
