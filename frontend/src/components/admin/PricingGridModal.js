'use client';

import { useEffect, useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';
import PricingFormulasTable from './PricingFormulasTable';
import { dayMonthYearLong, inputDate } from '../../lib/format';

// « 29,80 » ou « 29.80 » ; vide ou illisible → null, laissé au serveur pour le reste.
function parsePrice(value) {
  const text = value.trim().replace(',', '.');
  if (text === '') return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

const toField = (value) => value.toFixed(2).replace('.', ',');

// Le prix voté à l'AG part d'ordinaire avec la saison, au 1er janvier.
const nextJanuary = () => `${new Date().getFullYear() + 1}-01-01`;

const tomorrowField = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return inputDate(date);
};

export default function PricingGridModal({ current, onClose }) {
  const [small, setSmall] = useState(current ? toField(current.smallWeeklyPrice) : '');
  const [large, setLarge] = useState(current ? toField(current.largeWeeklyPrice) : '');
  const [effectiveFrom, setEffectiveFrom] = useState(nextJanuary);
  const [tomorrow] = useState(tomorrowField);
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [isDirty, setIsDirty] = useState(false);

  const smallWeeklyPrice = parsePrice(small);
  const largeWeeklyPrice = parsePrice(large);
  const complete = smallWeeklyPrice !== null && largeWeeklyPrice !== null;
  const key = `${smallWeeklyPrice}|${largeWeeklyPrice}`;

  /* Aperçu demandé au serveur après une pause de frappe. Une réponse ne vaut que
     pour les montants qui l'ont demandée : une saisie plus récente l'efface. */
  useEffect(() => {
    if (!complete) return undefined;

    let stale = false;
    const timer = setTimeout(() => {
      api.pricingGrids.preview({ smallWeeklyPrice, largeWeeklyPrice })
        .then((response) => { if (!stale) setPreview({ key, formulas: response.data.formulas }); })
        .catch((err) => { if (!stale) setPreview({ key, error: err.message }); });
    }, 300);

    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [complete, key, smallWeeklyPrice, largeWeeklyPrice]);

  const shown = complete && preview?.key === key ? preview : null;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await api.pricingGrids.create({ smallWeeklyPrice, largeWeeklyPrice, effectiveFrom, password });
      onClose(true, response.message);
    } catch (err) {
      // Le mot de passe reste saisi : une faute de frappe ne fait pas tout reprendre.
      setError(err.message);
      setBusy(false);
    }
  };

  const edit = (setter) => (event) => {
    setter(event.target.value);
    setIsDirty(true);
  };

  return (
    <AdminModal title="Programmer de nouveaux prix" width="820px" onClose={() => onClose(false)} isDirty={isDirty}>
      <form onSubmit={submit}>
        <div className="admin-form">
          <div className="admin-form-row">
            <div className="admin-form-field">
              <label htmlFor="grid-small" className="admin-field-label">Petit panier, € par semaine *</label>
              <input
                id="grid-small"
                type="text"
                inputMode="decimal"
                className="admin-input admin-input-mono"
                value={small}
                onChange={edit(setSmall)}
              />
            </div>
            <div className="admin-form-field">
              <label htmlFor="grid-large" className="admin-field-label">Grand panier, € par semaine *</label>
              <input
                id="grid-large"
                type="text"
                inputMode="decimal"
                className="admin-input admin-input-mono"
                value={large}
                onChange={edit(setLarge)}
              />
            </div>
          </div>

          <div className="admin-form-field">
            <label htmlFor="grid-from" className="admin-field-label">Date d&apos;effet *</label>
            <input
              id="grid-from"
              type="date"
              className="admin-input admin-input-mono"
              min={tomorrow}
              value={effectiveFrom}
              onChange={edit(setEffectiveFrom)}
              aria-describedby="grid-from-hint"
            />
            <p id="grid-from-hint" className="admin-field-hint">
              {effectiveFrom
                ? `Ces prix s'appliqueront aux contrats commençant à partir du ${dayMonthYearLong(`${effectiveFrom}T12:00:00`)}, y compris ceux demandés dès maintenant. Une demande déjà envoyée garde les prix affichés à son envoi, même acceptée après cette date. Les contrats déjà créés gardent leur prix.`
                : 'Au plus tôt demain.'}
            </p>
          </div>

          <div className="admin-pricing-preview" aria-live="polite">
            <span className="admin-mono-label">Aperçu des formules</span>
            {!complete && <p className="admin-pricing-preview-note">Saisissez les deux prix.</p>}
            {complete && !shown && <p className="admin-pricing-preview-note">Calcul…</p>}
            {shown?.error && (
              <div className="form-alert">
                <span className="form-alert-dot" />
                <span className="form-alert-text">{shown.error}</span>
              </div>
            )}
            {shown?.formulas && <PricingFormulasTable formulas={shown.formulas} before={current?.formulas} />}
          </div>

          <div className="admin-form-field">
            <label htmlFor="grid-password" className="admin-field-label">Votre mot de passe *</label>
            <input
              id="grid-password"
              type="password"
              className="admin-input"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-describedby="grid-password-hint"
            />
            <p id="grid-password-hint" className="admin-field-hint">
              Le journal garde la trace de cette action, qu&apos;elle réussisse ou qu&apos;elle soit refusée.
            </p>
          </div>

          {error && (
            <div className="form-alert">
              <span className="form-alert-dot" />
              <span className="form-alert-text">{error}</span>
            </div>
          )}
        </div>

        <div className="admin-modal-actions">
          <button
            type="submit"
            className="admin-btn-primary"
            disabled={busy || !shown?.formulas || !effectiveFrom || !password}
          >
            {busy ? 'Enregistrement…' : 'Enregistrer les nouveaux prix'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => onClose(false)} disabled={busy}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
