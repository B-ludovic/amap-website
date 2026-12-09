'use client';

import { useState } from 'react';
import { auth as authApi } from '../../lib/api';
import { profileError, profileForm } from '../../lib/profile';

function Field({ id, label, error, ...input }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <input id={id} name={id} className="input" aria-describedby={error ? 'account-profile-error' : undefined} {...input} />
    </div>
  );
}

export default function ProfileCard({ user, roleLabel, onSaved }) {
  const [mode, setMode] = useState('view'); // 'view' | 'profile' | 'email'
  const [form, setForm] = useState(() => profileForm(user));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const open = (next) => {
    setForm(profileForm(user));
    setEmail('');
    setPassword('');
    setError('');
    setFeedback('');
    setMode(next);
  };

  const close = () => {
    setError('');
    setMode('view');
  };

  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });

  const saveProfile = async (event) => {
    event.preventDefault();
    const invalid = profileError(form);
    if (invalid) {
      setError(invalid);
      return;
    }
    setWorking(true);
    try {
      const res = await authApi.updateMe(form);
      onSaved(res.data.user);
      setMode('view');
      setFeedback(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(false);
    }
  };

  const requestEmail = async (event) => {
    event.preventDefault();
    setWorking(true);
    try {
      const res = await authApi.requestEmailChange(email, password);
      setMode('view');
      setFeedback(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(false);
    }
  };

  const errorLine = error && (
    <p id="account-profile-error" className="field-error" role="alert">{error}</p>
  );

  return (
    <article className="account-card">
      <div className="account-card-head">
        <h2 className="account-card-title">Mes informations</h2>
      </div>
      <div className="account-info-body">
        {mode === 'profile' ? (
          <form className="account-profile-form" onSubmit={saveProfile} noValidate>
            <Field id="firstName" label="Prénom" value={form.firstName} onChange={change}
              maxLength={80} autoComplete="given-name" error={error} disabled={working} />
            <Field id="lastName" label="Nom" value={form.lastName} onChange={change}
              maxLength={80} autoComplete="family-name" error={error} disabled={working} />
            <Field id="phone" label="Téléphone" type="tel" value={form.phone} onChange={change}
              maxLength={20} autoComplete="tel" error={error} disabled={working} />
            <Field id="street" label="Rue" value={form.street} onChange={change}
              maxLength={200} autoComplete="street-address" error={error} disabled={working} />
            <div className="account-profile-row">
              <Field id="postalCode" label="Code postal" inputMode="numeric" value={form.postalCode}
                onChange={change} maxLength={5} autoComplete="postal-code" error={error} disabled={working} />
              <Field id="city" label="Ville" value={form.city} onChange={change}
                maxLength={100} autoComplete="address-level2" error={error} disabled={working} />
            </div>
            <p className="field-hint">
              Ces informations figurent sur vos contrats : un contrat téléchargé après la
              modification porte les nouvelles. Laissez les trois champs d’adresse vides pour
              l’effacer.
            </p>
            {errorLine}
            <div className="account-profile-actions">
              <button type="submit" className="btn btn-primary account-btn" disabled={working}>
                {working ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              <button type="button" className="btn btn-secondary account-btn" onClick={close} disabled={working}>
                Annuler
              </button>
            </div>
          </form>
        ) : mode === 'email' ? (
          <form className="account-profile-form" onSubmit={requestEmail} noValidate>
            <div className="account-info-row">
              <div className="account-label">Email</div>
              <div className="account-info-value is-mono">{user.email}</div>
            </div>
            <Field id="newEmail" label="Nouvelle adresse email" type="email" value={email}
              onChange={(event) => setEmail(event.target.value)} maxLength={200}
              autoComplete="email" error={error} disabled={working} />
            <Field id="emailPassword" label="Votre mot de passe" type="password" value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password" error={error} disabled={working} />
            {errorLine}
            <div className="account-profile-actions">
              <button type="submit" className="btn btn-primary account-btn" disabled={working || !email || !password}>
                {working ? 'Envoi…' : 'Envoyer le lien de confirmation'}
              </button>
              <button type="button" className="btn btn-secondary account-btn" onClick={close} disabled={working}>
                Annuler
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="account-info-row">
              <div className="account-label">Nom complet</div>
              <div className="account-info-value">{user.firstName} {user.lastName}</div>
            </div>
            <div className="account-info-row">
              <div className="account-label">Email</div>
              <div className="account-info-value is-mono">{user.email}</div>
            </div>
            {user.phone && (
              <div className="account-info-row">
                <div className="account-label">Téléphone</div>
                <div className="account-info-value is-mono">{user.phone}</div>
              </div>
            )}
            {user.address && (
              <div className="account-info-row">
                <div className="account-label">Adresse</div>
                <div className="account-info-value is-address">{user.address}</div>
              </div>
            )}
            <div className="account-info-row">
              <div className="account-label">Rôle</div>
              <span className="account-role">{roleLabel}</span>
            </div>

            {feedback && <p className="account-profile-feedback" role="status">{feedback}</p>}

            <button type="button" className="btn btn-secondary account-btn account-btn-block" onClick={() => open('profile')}>
              Modifier mes informations
            </button>
            <button type="button" className="btn btn-secondary account-btn account-btn-block" onClick={() => open('email')}>
              Changer d’adresse email
            </button>
          </>
        )}
      </div>
    </article>
  );
}
