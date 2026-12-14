'use client';

import { useState } from 'react';
import Image from 'next/image';
import { auth as authApi } from '../../lib/api';
import { dayMonthYearLong } from '../../lib/format';
import { codeSaisi, fichierCodesSecours, formatSecret } from '../../lib/twoFactor';

function telecharger(texte, nom) {
  const url = URL.createObjectURL(new Blob([texte], { type: 'text/plain;charset=utf-8' }));
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  URL.revokeObjectURL(url);
}

export default function TwoFactorCard({ user, onChange }) {
  const [etape, setEtape] = useState('vue'); // 'vue' | 'motDePasse' | 'qr' | 'codes' | 'retrait'
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [secours, setSecours] = useState(false);
  const [inscription, setInscription] = useState(null);
  const [codes, setCodes] = useState([]);
  const [ranges, setRanges] = useState(false);
  const [copies, setCopies] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const ouvrir = (suivante) => {
    setPassword('');
    setCode('');
    setSecours(false);
    setError('');
    setEtape(suivante);
  };

  const fermer = () => {
    setInscription(null);
    setCodes([]);
    ouvrir('vue');
  };

  const agir = async (action) => {
    setWorking(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(false);
    }
  };

  const demanderQr = (event) => {
    event.preventDefault();
    agir(async () => {
      const res = await authApi.totpSetup(password);
      setInscription(res.data);
      ouvrir('qr');
    });
  };

  const activer = (event) => {
    event.preventDefault();
    agir(async () => {
      const res = await authApi.totpEnable(code);
      setInscription(null);
      setCodes(res.data.recoveryCodes);
      setRanges(false);
      setCopies(false);
      ouvrir('codes');
      onChange({ totpEnabledAt: new Date().toISOString() });
    });
  };

  const retirer = (event) => {
    event.preventDefault();
    agir(async () => {
      await authApi.totpDisable(secours ? { password, recoveryCode: code } : { password, code });
      ouvrir('vue');
      onChange({ totpEnabledAt: null });
    });
  };

  const copier = async () => {
    await navigator.clipboard.writeText(codes.join('\n'));
    setCopies(true);
  };

  const errorLine = error && (
    <p id="account-totp-error" className="field-error" role="alert">{error}</p>
  );

  const champMotDePasse = (
    <div className="field">
      <label className="field-label" htmlFor="totp-password">Votre mot de passe</label>
      <input id="totp-password" type="password" className="input" autoComplete="current-password"
        value={password} onChange={(event) => setPassword(event.target.value)} disabled={working}
        aria-describedby={error ? 'account-totp-error' : undefined} />
    </div>
  );

  const champCode = (
    <div className="field">
      <label className="field-label" htmlFor="totp-card-code">
        {secours ? 'Code de secours' : 'Code de l’application'}
      </label>
      <input key={secours ? 'secours' : 'code'} id="totp-card-code" type="text"
        className="input account-totp-code-input"
        inputMode={secours ? 'text' : 'numeric'} autoComplete={secours ? 'off' : 'one-time-code'}
        placeholder={secours ? 'XXXXX-XXXXX' : '123456'} maxLength={secours ? 20 : undefined}
        value={code}
        onChange={(event) => setCode(secours ? event.target.value.toUpperCase() : codeSaisi(event.target.value))}
        disabled={working} aria-describedby={error ? 'account-totp-error' : undefined} />
      {etape === 'retrait' && (
        <button type="button" className="reveal-toggle account-totp-toggle" disabled={working}
          onClick={() => { setSecours(!secours); setCode(''); }}>
          {secours ? 'Utiliser l’application' : 'Utiliser un code de secours'}
        </button>
      )}
    </div>
  );

  const codeComplet = secours ? code.trim().length >= 10 : code.length === 6;

  const actions = (libelle, enCours, desactive) => (
    <div className="account-profile-actions">
      <button type="submit" className="btn btn-primary account-btn" disabled={working || desactive}>
        {working ? enCours : libelle}
      </button>
      <button type="button" className="btn btn-secondary account-btn" onClick={fermer} disabled={working}>
        Annuler
      </button>
    </div>
  );

  return (
    <article className="account-card">
      <div className="account-card-head">
        <h2 className="account-card-title">Double authentification</h2>
      </div>
      <div className="account-data-body">
        {etape === 'motDePasse' && (
          <form className="account-profile-form" onSubmit={demanderQr} noValidate>
            <p className="account-data-text">
              Il vous faut une application d’authentification sur votre téléphone. Confirmez
              d’abord votre mot de passe.
            </p>
            {champMotDePasse}
            {errorLine}
            {actions('Continuer', 'Vérification…', !password)}
          </form>
        )}

        {etape === 'qr' && inscription && (
          <form className="account-profile-form" onSubmit={activer} noValidate>
            <p className="account-data-text">
              Scannez ce QR code avec votre application, puis saisissez le code à six chiffres
              qu’elle affiche.
            </p>
            <Image src={inscription.qrCode} alt="QR code à scanner avec votre application d’authentification"
              width={200} height={200} unoptimized className="account-totp-qr" />
            <p className="account-totp-key-label">Impossible de scanner ? Saisissez cette clé :</p>
            <p className="account-totp-key">{formatSecret(inscription.secret)}</p>
            {champCode}
            {errorLine}
            {actions('Activer', 'Activation…', code.length !== 6)}
          </form>
        )}

        {etape === 'codes' && (
          <>
            <p className="account-data-text">
              Double authentification activée. Voici vos dix codes de secours : chacun ouvre
              votre compte une fois, le jour où vous n’avez plus votre téléphone. Ils ne seront
              plus affichés.
            </p>
            <ol className="account-totp-codes">
              {codes.map((secoursCode) => <li key={secoursCode}>{secoursCode}</li>)}
            </ol>
            <div className="account-totp-codes-actions">
              <button type="button" className="btn btn-secondary account-btn" onClick={copier}>
                {copies ? 'Copiés' : 'Copier'}
              </button>
              <button type="button" className="btn btn-secondary account-btn"
                onClick={() => telecharger(fichierCodesSecours(codes, user.email), 'codes-de-secours-aux-ptits-pois.txt')}>
                Télécharger
              </button>
            </div>
            <label className="account-totp-check">
              <input type="checkbox" checked={ranges} onChange={(event) => setRanges(event.target.checked)} />
              Je les ai mis en lieu sûr
            </label>
            <button type="button" className="btn btn-primary account-btn account-btn-block"
              onClick={fermer} disabled={!ranges}>
              Terminer
            </button>
          </>
        )}

        {etape === 'retrait' && (
          <form className="account-profile-form" onSubmit={retirer} noValidate>
            <p className="account-data-text">
              Sans elle, votre compte ne tiendra plus qu’à votre mot de passe.
            </p>
            {champMotDePasse}
            {champCode}
            {errorLine}
            {actions('Désactiver', 'Désactivation…', !password || !codeComplet)}
          </form>
        )}

        {etape === 'vue' && (
          <>
            <p className="account-data-text">
              {user.totpEnabledAt
                ? `Active depuis le ${dayMonthYearLong(user.totpEnabledAt)} : chaque connexion demande, après le mot de passe, le code de votre application.`
                : 'Votre compte ne tient qu’à votre mot de passe. Activée, la double authentification demande en plus, à chaque connexion, un code à six chiffres donné par une application de votre téléphone.'}
            </p>
            <div className="account-data-actions">
              <button type="button" className="btn btn-secondary account-btn account-btn-block"
                onClick={() => ouvrir(user.totpEnabledAt ? 'retrait' : 'motDePasse')}>
                {user.totpEnabledAt ? 'Désactiver la double authentification' : 'Activer la double authentification'}
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
