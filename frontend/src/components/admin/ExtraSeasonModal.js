'use client';

import { useEffect, useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';
import { KIND_LABELS, deliveryDay } from '../../lib/extraContractSeasons';

// Création sans saison ; modification d'une saison existante, dont la sorte ne change plus.
export default function ExtraSeasonModal({ season, onClose }) {
  const [form, setForm] = useState({
    kind: season?.kind ?? 'GROCERY',
    label: season?.label ?? '',
    producerId: season?.producerId ?? '',
    maxPaymentCount: season?.maxPaymentCount ?? 1,
    chequePayee: season?.chequePayee ?? '',
    secondPaymentDateId: season?.secondPaymentDateId ?? '',
  });
  const [producers, setProducers] = useState([]);
  const [isDirty, setIsDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    api.admin.producers.getAll()
      .then((response) => {
        if (current) setProducers(response.data);
      })
      .catch((err) => {
        if (current) setError(err.message);
      });
    return () => { current = false; };
  }, []);

  const setField = (key) => (event) => {
    setForm((previous) => ({ ...previous, [key]: event.target.value }));
    setIsDirty(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const { kind, secondPaymentDateId, ...fields } = form;
    const data = { ...fields, maxPaymentCount: Number(form.maxPaymentCount) };
    try {
      const response = season
        ? await api.extraContractSeasons.update(season.id, { ...data, secondPaymentDateId: secondPaymentDateId || null })
        : await api.extraContractSeasons.create({ kind, ...data });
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
          {!season && (
            <div className="admin-form-field">
              <label htmlFor="season-kind" className="admin-field-label">Contrat *</label>
              <select id="season-kind" className="admin-select-full" value={form.kind} onChange={setField('kind')}>
                {Object.entries(KIND_LABELS).map(([kind, label]) => (
                  <option key={kind} value={kind}>{label}</option>
                ))}
              </select>
            </div>
          )}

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

          <div className="admin-form-field">
            <label htmlFor="season-producer" className="admin-field-label">Ferme *</label>
            <select
              id="season-producer"
              className="admin-select-full"
              value={form.producerId}
              onChange={setField('producerId')}
              aria-describedby="season-producer-hint"
            >
              <option value="">Choisir une ferme</option>
              {producers.map((producer) => (
                <option key={producer.id} value={producer.id}>{producer.name}</option>
              ))}
            </select>
            <p id="season-producer-hint" className="admin-field-hint">
              Une ferme absente de la liste se crée d&apos;abord dans l&apos;écran Producteurs.
            </p>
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

          {season && Number(form.maxPaymentCount) === 2 && (
            <div className="admin-form-field">
              <label htmlFor="season-second-payment" className="admin-field-label">Livraison du 2e règlement</label>
              <select
                id="season-second-payment"
                className="admin-select-full"
                value={form.secondPaymentDateId}
                onChange={setField('secondPaymentDateId')}
                aria-describedby="season-second-payment-hint"
              >
                <option value="">Choisir une livraison</option>
                {season.dates.slice(1).map((date) => (
                  <option key={date.id} value={date.id}>{deliveryDay(date.date)}</option>
                ))}
              </select>
              <p id="season-second-payment-hint" className="admin-field-hint">
                Le 1er règlement tombe à la première livraison commandée par l&apos;adhérent&nbsp;; le 2e, à celle-ci.
              </p>
            </div>
          )}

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
