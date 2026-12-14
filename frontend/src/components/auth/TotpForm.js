'use client';

import { useState } from 'react';
import { codeSaisi } from '../../lib/twoFactor';

// Seconde étape de la connexion : le code de l'application, ou un code de secours.
function TotpForm({ onSubmit, onBack, loading, error }) {
  const [secours, setSecours] = useState(false);
  const [valeur, setValeur] = useState('');

  const basculer = () => {
    setSecours(!secours);
    setValeur('');
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    onSubmit(secours ? { recoveryCode: valeur.trim() } : { code: valeur });
  };

  const complet = secours ? valeur.trim().length >= 10 : valeur.length === 6;

  return (
    <form onSubmit={handleSubmit} className="login-form" noValidate>
      <div className="field">
        <div className="field-head">
          <label htmlFor="totp-code" className="field-label">
            {secours ? 'Code de secours' : 'Code à six chiffres'}
          </label>
          <button type="button" className="reveal-toggle" onClick={basculer} disabled={loading}>
            {secours ? 'Utiliser l’application' : 'Utiliser un code de secours'}
          </button>
        </div>
        <input
          key={secours ? 'secours' : 'code'}
          type="text"
          id="totp-code"
          name={secours ? 'recoveryCode' : 'code'}
          className={`input login-code-input ${error ? 'input-error' : ''}`}
          inputMode={secours ? 'text' : 'numeric'}
          autoComplete={secours ? 'off' : 'one-time-code'}
          maxLength={secours ? 20 : undefined}
          placeholder={secours ? 'XXXXX-XXXXX' : '123456'}
          value={valeur}
          onChange={(event) => setValeur(secours ? event.target.value.toUpperCase() : codeSaisi(event.target.value))}
          disabled={loading}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'totp-code-error' : 'totp-code-hint'}
        />
        {error ? (
          <span id="totp-code-error" className="field-error" role="alert">{error}</span>
        ) : (
          <span id="totp-code-hint" className="field-hint">
            {secours ? 'Chaque code de secours ne sert qu’une fois.' : 'Le code change toutes les trente secondes.'}
          </span>
        )}
      </div>

      <button type="submit" className="form-submit login-submit" disabled={loading || !complet}>
        {loading ? 'Vérification…' : 'Valider'}
      </button>
      <button type="button" className="login-secondary" onClick={onBack} disabled={loading}>
        Revenir au mot de passe
      </button>
    </form>
  );
}

export default TotpForm;
