'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle, XCircle, Loader, MailCheck } from 'lucide-react';
import { auth as authApi } from '../../../../lib/api';

// Au clic, jamais au chargement : voir auth/confirm-email/[token].
export default function ConfirmEmailChangePage() {
  const { token } = useParams();
  const [status, setStatus] = useState('idle'); // 'idle' | 'loading' | 'success' | 'error'
  const [message, setMessage] = useState('');

  const confirmer = async () => {
    if (!token || status === 'loading') return;
    setStatus('loading');
    try {
      await authApi.confirmEmailChange(token);
      setStatus('success');
    } catch (err) {
      setStatus('error');
      setMessage(err.message || 'Lien invalide ou expiré : refaites la demande depuis votre espace adhérent.');
    }
  };

  return (
    <div className="auth-page">
      <div className="container">
        <div className="auth-container">
          {status === 'idle' && (
            <div className="auth-success-state">
              <div className="auth-loading-icon">
                <MailCheck size={64} />
              </div>
              <h1 className="auth-title">Confirmez votre nouvelle adresse email</h1>
              <div className="auth-success-actions">
                <button className="btn btn-primary" onClick={confirmer}>
                  Confirmer cette adresse
                </button>
              </div>
            </div>
          )}

          {status === 'loading' && (
            <div className="auth-success-state">
              <div className="auth-loading-icon">
                <Loader size={64} />
              </div>
              <p>Confirmation en cours...</p>
            </div>
          )}

          {status === 'success' && (
            <div className="auth-success-state">
              <div className="auth-success-icon">
                <CheckCircle size={64} />
              </div>
              <h1 className="auth-title">Adresse email confirmée</h1>
              <p className="auth-description">
                La connexion et nos emails passent désormais par cette adresse.
              </p>
              <div className="auth-success-actions">
                <Link href="/compte" className="btn btn-primary">
                  Mon espace adhérent
                </Link>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="auth-success-state">
              <div className="auth-error-icon">
                <XCircle size={64} />
              </div>
              <h1 className="auth-title">Confirmation échouée</h1>
              <p className="auth-description">{message}</p>
              <div className="auth-success-actions">
                <Link href="/compte" className="btn btn-primary">
                  Mon espace adhérent
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
