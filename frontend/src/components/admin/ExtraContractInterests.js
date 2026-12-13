'use client';

import { useEffect, useState } from 'react';
import api from '../../lib/api';
import { useModal } from '../../contexts/ModalContext';
import AdminModal from './AdminModal';
import { dayMonthYear, dayMonthYearLong, phone, plural } from '../../lib/format';
import {
  DECIDED,
  FILTERS,
  REQUESTS_CHANGED,
  accordFor,
  confirmations,
  statusOf,
} from '../../lib/extraContractRequests';

const enCours = (n) => `${n} ${plural(n, 'demande en cours', 'demandes en cours')}`;

// Les demandes des adhérents pour ce contrat, et la décision de l'équipe.
export default function ExtraContractInterests({ contract }) {
  const { showSuccess, showError, showConfirm } = useModal();

  const [requests, setRequests] = useState([]);
  const [interested, setInterested] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  // Incrémenté pour relire la liste après un changement de statut.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api.extraContracts.getAll({ contract: contract.slug, ...(filter !== 'ALL' && { status: filter }) })
      .then((response) => {
        if (!current) return;
        setRequests(response.data.requests);
        setInterested(response.data.contracts.find((item) => item.id === contract.id)?.interested ?? 0);
      })
      .catch((error) => {
        if (current) showError('Erreur', error.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [contract.id, contract.slug, filter, version, showError]);

  const openRequest = (request) => {
    setSelected(request);
    setNotes(request.adminNotes ?? '');
  };

  const applyStatus = async (status) => {
    setBusy(true);
    try {
      const response = await api.extraContracts.updateStatus(selected.id, { status, adminNotes: notes });
      showSuccess('Demande mise à jour', response.message);
      setSelected(null);
      setVersion((value) => value + 1);
      window.dispatchEvent(new Event(REQUESTS_CHANGED));
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
    }
  };

  // Accepter et refuser sont définitifs et partent par email : confirmés d'abord.
  const decide = (status) => {
    const { title, message } = confirmations(selected)[status];
    showConfirm(title, message, () => applyStatus(status));
  };

  return (
    <section className="admin-panel admin-extra-panel">
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">Demandes</h2>
        <span className="admin-extra-count">{enCours(interested)}</span>
      </div>

      <div className="admin-extra-filters">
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
      </div>

      {loading ? (
        <p className="admin-empty">Chargement…</p>
      ) : requests.length === 0 ? (
        <p className="admin-empty">Personne avec ce filtre.</p>
      ) : (
        <>
          <div className="admin-table-head admin-extra-row" aria-hidden="true">
            <span>Adhérent</span>
            <span>Contact</span>
            <span>Demande du</span>
            <span>Statut</span>
            <span />
          </div>
          <ul className="admin-extra-list">
            {requests.map((request) => {
              const status = statusOf(request);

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
                    Traiter
                    <span className="sr-only"> — {request.firstName} {request.lastName}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {selected && (
        <AdminModal
          title={`${contract.label} · ${selected.firstName} ${selected.lastName}`}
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
              <span className="admin-field-label">Demande du</span>
              <div className="admin-fact-value">{dayMonthYear(selected.createdAt)}</div>
            </div>
            <div>
              <span className="admin-field-label">Statut</span>
              <div className="admin-fact-value">{statusOf(selected).label}</div>
            </div>
            {selected.status === 'APPROVED' && (
              <div>
                <span className="admin-field-label">Accord pour</span>
                <div className="admin-fact-value">{accordFor(selected.season)}</div>
              </div>
            )}
            {selected.solidarity && (
              <div>
                <span className="admin-field-label">Contrat légumes</span>
                <div className="admin-fact-value">Au tarif solidaire : l’équipe fait le point avec cette personne.</div>
              </div>
            )}
          </div>

          {DECIDED.includes(selected.status) && selected.processedAt && (
            <p className="admin-field-hint admin-extra-decision">
              Décision du {dayMonthYearLong(selected.processedAt)} : elle ne se change plus.
            </p>
          )}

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
            {selected.status === 'PENDING' && (
              <button
                type="button"
                className="admin-btn-ghost"
                onClick={() => applyStatus('IN_PROGRESS')}
                disabled={busy}
              >
                Mettre à l’étude
              </button>
            )}
            {!DECIDED.includes(selected.status) && (
              <>
                <button type="button" className="admin-btn-primary" onClick={() => decide('APPROVED')} disabled={busy}>
                  Accepter
                </button>
                <button type="button" className="admin-btn-ghost" onClick={() => decide('REJECTED')} disabled={busy}>
                  Refuser
                </button>
              </>
            )}
            <button
              type="button"
              className="admin-btn-ghost"
              onClick={() => applyStatus(selected.status)}
              disabled={busy}
            >
              Enregistrer les notes
            </button>
          </div>
        </AdminModal>
      )}
    </section>
  );
}
