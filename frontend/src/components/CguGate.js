'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '../contexts/AuthContext';
import { auth as authApi } from '../lib/api';
import { needsCguAcceptance } from '../lib/cgu';
import { CGU_EFFECTIVE_DATE, CGU_VERSION } from '../constants/cgu';
import '../styles/components/cgu-gate.css';

const REQUIRED = 'Acceptez les conditions générales d’utilisation pour continuer.';

// Un compte créé avant la case d'acceptation accepte les CGU avant toute autre page.
export default function CguGate({ children }) {
  const pathname = usePathname();
  const { user, updateUser, logout } = useAuth();
  const [checked, setChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  if (!needsCguAcceptance(user, pathname)) return children;

  const accept = async (event) => {
    event.preventDefault();
    if (!checked) {
      setError(REQUIRED);
      return;
    }
    setSending(true);
    setError('');
    try {
      await authApi.acceptCgu(CGU_VERSION);
      updateUser({ ...user, cguAccepted: true });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="cgu-gate" aria-labelledby="cgu-gate-title">
      <div className="container">
        <form className="cgu-gate-panel" onSubmit={accept} noValidate>
          <h1 id="cgu-gate-title" className="cgu-gate-title">Conditions générales d’utilisation</h1>
          <p className="cgu-gate-lede">
            Pour continuer, lisez et acceptez les{' '}
            <a href="/cgu" target="_blank" rel="noopener noreferrer">conditions générales d’utilisation</a>{' '}
            (version {CGU_VERSION}, en vigueur depuis le {CGU_EFFECTIVE_DATE}).
          </p>

          <label htmlFor="cgu-gate-accept" className={`cgu-gate-consent${error ? ' cgu-gate-consent-error' : ''}`}>
            <input
              type="checkbox"
              id="cgu-gate-accept"
              className="cgu-gate-box"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              disabled={sending}
              aria-describedby={error ? 'cgu-gate-error' : undefined}
            />
            <span>J’ai lu et j’accepte les conditions générales d’utilisation (version {CGU_VERSION}).</span>
          </label>
          {error && <span id="cgu-gate-error" className="field-error" role="alert">{error}</span>}

          <div className="cgu-gate-actions">
            <button type="submit" className="btn btn-primary btn-lg" disabled={sending}>
              {sending ? 'Enregistrement…' : 'Continuer'}
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={logout} disabled={sending}>
              Se déconnecter
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
