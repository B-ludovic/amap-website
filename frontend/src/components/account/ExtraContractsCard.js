'use client';

import { useState } from 'react';
import Link from 'next/link';
import api from '../../lib/api';
import { extraContractsView } from '../../lib/extraContracts';
import { CONTACT_EMAIL } from '../../constants/association';

/* Contrats œufs et épicerie : avant leurs conditions, l'adhérent dit s'il est
   intéressé. La liste vient de la page ; onChange la relit après chaque geste. */
export default function ExtraContractsCard({ contracts, onChange }) {
  const [busyKind, setBusyKind] = useState(null);
  const [feedback, setFeedback] = useState('');

  const view = extraContractsView(contracts, CONTACT_EMAIL);

  const act = async (item, request, success) => {
    setBusyKind(item.kind);
    setFeedback('');
    try {
      await request(item.kind);
      setFeedback(success);
    } catch (error) {
      setFeedback(error.message);
    }
    await onChange();
    setBusyKind(null);
  };

  return (
    <article className="account-card">
      <div className="account-card-head">
        <h2 className="account-card-title">Œufs et épicerie</h2>
      </div>

      <div className="account-extra-body">
        <p className="account-extra-intro">
          Deux nouveaux contrats se préparent. Dites-nous s’ils vous intéressent : l’équipe s’en
          sert pour les organiser avec les producteurs.
        </p>

        {view.failed ? (
          <p className="account-extra-intro">{view.message}</p>
        ) : (
          <ul className="account-extra-list">
            {view.items.map((item) => (
              <li key={item.kind} className="account-extra">
                <div>
                  <div className="account-extra-name">{item.label}</div>
                  <div className="account-extra-meta">
                    {item.availability}
                    {item.action !== 'CONTACT' && item.text && ` · ${item.text}`}
                  </div>
                  {item.action === 'CONTACT' && (
                    <p className="account-extra-contact">
                      {item.text} <a href={item.mailto}>Écrire à l’AMAP</a>
                    </p>
                  )}
                </div>

                {item.action === 'ORDER' && (
                  <Link href={item.href} className="btn btn-primary account-extra-btn">
                    Remplir le contrat
                    <span className="sr-only"> — {item.label}</span>
                  </Link>
                )}

                {item.action === 'INTEREST' && (
                  <button
                    type="button"
                    className="btn btn-primary account-extra-btn"
                    onClick={() => act(item, api.extraContracts.expressInterest, `${item.label} : intérêt enregistré.`)}
                    disabled={busyKind !== null}
                  >
                    {busyKind === item.kind ? 'Envoi…' : 'Je suis intéressé·e'}
                    <span className="sr-only"> — {item.label}</span>
                  </button>
                )}

                {item.action === 'WITHDRAW' && (
                  <button
                    type="button"
                    className="btn btn-secondary account-extra-btn"
                    onClick={() => act(item, api.extraContracts.withdrawInterest, `${item.label} : intérêt retiré.`)}
                    disabled={busyKind !== null}
                  >
                    {busyKind === item.kind ? 'Envoi…' : 'Retirer mon intérêt'}
                    <span className="sr-only"> — {item.label}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {view.support && (
          <p className="account-extra-note">
            {view.support.text} <a href={view.support.mailto}>Écrire à l’AMAP</a>
          </p>
        )}

        <p className="account-extra-feedback" role="status">{feedback}</p>
      </div>
    </article>
  );
}
