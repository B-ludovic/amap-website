'use client';

import { useEffect, useState } from 'react';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import AdminModal from '../../../components/admin/AdminModal';
import { dayMonthYear, phone, plural } from '../../../lib/format';
import '../../../styles/admin/extra-contracts.css';

const STATUS = {
  PENDING: { label: 'Nouveau', tone: 'admin-badge-amber' },
  IN_PROGRESS: { label: 'Contacté', tone: 'admin-badge-brown' },
  ARCHIVED: { label: 'Archivé', tone: '' },
};

const FILTERS = [
  { key: 'ALL', label: 'Tous' },
  { key: 'PENDING', label: 'Nouveaux' },
  { key: 'IN_PROGRESS', label: 'Contactés' },
  { key: 'ARCHIVED', label: 'Archivés' },
];

const personnes = (n) => `${n} ${plural(n, 'personne intéressée', 'personnes intéressées')}`;

export default function AdminExtraContractsPage() {
  const { showSuccess, showError } = useModal();

  const [contracts, setContracts] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  // Incrémenté pour relire la liste après un changement de statut.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api.extraContracts.getAll(filter === 'ALL' ? {} : { status: filter })
      .then((response) => {
        if (!current) return;
        setContracts(response.data.contracts);
        setRequests(response.data.requests);
      })
      .catch((error) => {
        if (current) showError('Erreur', error.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [filter, version, showError]);

  const openRequest = (request) => {
    setSelected(request);
    setNotes(request.adminNotes ?? '');
  };

  const applyStatus = async (status, success) => {
    setBusy(true);
    try {
      await api.extraContracts.updateStatus(selected.id, { status, adminNotes: notes });
      showSuccess('Intérêt mis à jour', success);
      setSelected(null);
      setVersion((value) => value + 1);
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
    }
  };

  const labelOf = (kind) => contracts.find((contract) => contract.kind === kind)?.label ?? kind;

  return (
    <div className="admin-extra">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Contrats œufs et épicerie</h1>
          <p className="admin-title-lead">
            Les adhérents qui se sont déclarés intéressés depuis leur espace, en attendant les
            conditions des deux contrats : de quoi les dimensionner avec les producteurs.
          </p>
        </div>
      </div>

      <div className="admin-pills">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`admin-pill ${filter === item.key ? 'admin-pill-active' : ''}`}
            onClick={() => {
              setLoading(true);
              setFilter(item.key);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="admin-empty">Chargement…</p>
      ) : (
        contracts.map((contract) => {
          const rows = requests.filter((request) => request.kind === contract.kind);

          return (
            <section key={contract.kind} className="admin-panel admin-extra-panel">
              <div className="admin-panel-head">
                <h2 className="admin-panel-title">{contract.label}</h2>
                <span className="admin-extra-count">{personnes(contract.interested)}</span>
              </div>

              {rows.length === 0 ? (
                <p className="admin-empty">Personne avec ce filtre.</p>
              ) : (
                <>
                  <div className="admin-table-head admin-extra-row" aria-hidden="true">
                    <span>Adhérent</span>
                    <span>Contact</span>
                    <span>Intérêt du</span>
                    <span>Statut</span>
                    <span />
                  </div>
                  <ul className="admin-extra-list">
                    {rows.map((request) => {
                      const status = STATUS[request.status] ?? { label: request.status, tone: '' };

                      return (
                        <li key={request.id} className="admin-table-row admin-extra-row">
                          <div className="admin-extra-person">
                            <span className="admin-cell-strong">{request.firstName} {request.lastName}</span>
                            {request.solidarity && (
                              <span className="admin-badge admin-badge-solidarity">Solidaire</span>
                            )}
                          </div>
                          <div className="admin-extra-contact admin-cell-muted">
                            <span>{request.email}</span>
                            <span>{phone(request.phone)}</span>
                          </div>
                          <span className="admin-cell-muted">{dayMonthYear(request.createdAt)}</span>
                          <span><span className={`admin-badge ${status.tone}`}>{status.label}</span></span>
                          <button type="button" className="admin-btn-link" onClick={() => openRequest(request)}>
                            Suivre
                            <span className="sr-only"> — {request.firstName} {request.lastName}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          );
        })
      )}

      {selected && (
        <AdminModal
          title={`${labelOf(selected.kind)} · ${selected.firstName} ${selected.lastName}`}
          onClose={() => setSelected(null)}
          isDirty={notes !== (selected.adminNotes ?? '')}
        >
          <div className="admin-facts">
            <div>
              <span className="admin-field-label">Contact</span>
              <div className="admin-fact-value admin-fact-value-mono">
                {selected.email}
                <br />
                {phone(selected.phone)}
              </div>
            </div>
            <div>
              <span className="admin-field-label">Intérêt du</span>
              <div className="admin-fact-value">{dayMonthYear(selected.createdAt)}</div>
            </div>
            <div>
              <span className="admin-field-label">Statut</span>
              <div className="admin-fact-value">{STATUS[selected.status]?.label ?? selected.status}</div>
            </div>
            {selected.solidarity && (
              <div>
                <span className="admin-field-label">Contrat légumes</span>
                <div className="admin-fact-value">Au tarif solidaire : l’équipe fait le point avec cette personne.</div>
              </div>
            )}
          </div>

          <div style={{ marginBottom: '26px' }}>
            <label htmlFor="admin-extra-notes" className="admin-field-label">Notes internes</label>
            <textarea
              id="admin-extra-notes"
              className="admin-textarea"
              rows={3}
              placeholder="Notes internes (appel passé, quantités souhaitées…)"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              aria-describedby="admin-extra-notes-hint"
            />
            <p id="admin-extra-notes-hint" className="admin-field-hint">
              Absentes des emails et de l&apos;export de l&apos;adhérent, mais communicables s&apos;il
              exerce son droit d&apos;accès : restez factuel.
            </p>
          </div>

          <div className="admin-modal-actions">
            {selected.status === 'PENDING' ? (
              <button
                type="button"
                className="admin-btn-primary"
                onClick={() => applyStatus('IN_PROGRESS', 'La personne est marquée comme contactée.')}
                disabled={busy}
              >
                Marquer contacté
              </button>
            ) : (
              <button
                type="button"
                className="admin-btn-ghost"
                onClick={() => applyStatus('PENDING', 'L’intérêt est remis en attente.')}
                disabled={busy}
              >
                Remettre en attente
              </button>
            )}
            <button
              type="button"
              className="admin-btn-ghost"
              onClick={() => applyStatus(selected.status, 'Les notes internes ont été enregistrées.')}
              disabled={busy}
            >
              Enregistrer les notes
            </button>
            {selected.status !== 'ARCHIVED' && (
              <span className="admin-modal-actions-end">
                <button
                  type="button"
                  className="admin-btn-ghost"
                  onClick={() => applyStatus('ARCHIVED', 'L’intérêt est archivé.')}
                  disabled={busy}
                >
                  Archiver
                </button>
              </span>
            )}
          </div>
        </AdminModal>
      )}
    </div>
  );
}
