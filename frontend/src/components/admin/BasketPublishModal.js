'use client';

import { useState } from 'react';
import api from '../../lib/api';
import { useModal } from '../../contexts/ModalContext';
import AdminModal from './AdminModal';

export default function BasketPublishModal({ basket, onClose, onPublished }) {
  const { showSuccess, showError } = useModal();
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);

  const publish = async () => {
    setBusy(true);
    try {
      await api.weeklyBaskets.publish(basket.id, { notify });
      showSuccess('Panier publié', notify ? 'Les adhérents ont été prévenus.' : 'Le panier est en ligne, sans courriel.');
      onPublished();
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal title="Publier le panier" width="560px" onClose={onClose}>
      <div className="admin-form">
        <p className="admin-basket-publish-lead">
          Publier la semaine {basket.weekNumber} : les adhérents le verront sur le site.
        </p>
        <label className="admin-choice">
          <input
            type="checkbox"
            checked={notify}
            onChange={(event) => setNotify(event.target.checked)}
            aria-describedby="admin-basket-publish-hint"
          />
          <span>Prévenir les abonnés par courriel</span>
        </label>
        <p id="admin-basket-publish-hint" className="admin-basket-publish-hint">
          Chaque abonné reçoit la liste de sa formule ; ceux d’une formule vide ne reçoivent rien.
        </p>
      </div>

      <div className="admin-modal-actions">
        <button type="button" className="admin-btn-forest" onClick={publish} disabled={busy}>
          Publier
        </button>
        <button type="button" className="admin-btn-ghost" onClick={onClose}>
          Annuler
        </button>
      </div>
    </AdminModal>
  );
}
