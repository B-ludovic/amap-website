'use client';

import { useState } from 'react';
import Link from 'next/link';
import api from '../../lib/api';
import { extraContractsView } from '../../lib/extraContracts';
import { CONTACT_EMAIL } from '../../constants/association';
import ExtraOrderDetail from './ExtraOrderDetail';
import ExtraPaymentsList from './ExtraPaymentsList';

/* Contrats en plus des légumes : l'adhérent fait sa demande, remplit son contrat
   une fois la demande acceptée, puis suit sa commande. La liste vient de la page ;
   onChange la relit après chaque geste. */
export default function ExtraContractsCard({ contracts, onChange }) {
  const [busySlug, setBusySlug] = useState(null);
  const [feedback, setFeedback] = useState('');

  const view = extraContractsView(contracts, CONTACT_EMAIL);

  const act = async (item, request, success) => {
    setBusySlug(item.slug);
    setFeedback('');
    try {
      await request(item.slug);
      setFeedback(success);
    } catch (error) {
      setFeedback(error.message);
    }
    await onChange();
    setBusySlug(null);
  };

  const download = async (item) => {
    setBusySlug(item.slug);
    setFeedback('');
    try {
      await api.extraContracts.downloadContract(item.contract);
    } catch (error) {
      setFeedback(error.message);
    }
    setBusySlug(null);
  };

  return (
    <article className="account-card">
      <div className="account-card-head">
        <h2 className="account-card-title">Autres contrats</h2>
      </div>

      <div className="account-extra-body">
        <p className="account-extra-intro">
          Des contrats en plus des légumes, chacun avec son producteur. Faites votre demande :
          une fois acceptée par l’équipe, vous remplissez votre contrat ici.
        </p>

        {view.failed ? (
          <p className="account-extra-intro">{view.message}</p>
        ) : (
          <ul className="account-extra-list">
            {view.items.map((item) => (
              <li key={item.slug} className="account-extra">
                <div>
                  <div className="account-extra-name">{item.label}</div>
                  <div className="account-extra-meta">
                    {item.availability}
                    {item.action !== 'CONTACT' && item.text && ` · ${item.text}`}
                  </div>
                  {item.order && <p className="account-extra-order">{item.order.summary}</p>}
                  {item.order?.payments && <ExtraPaymentsList payments={item.order.payments} />}
                  {item.rejected && <p className="account-extra-order">{item.rejected}</p>}
                  {item.action === 'CONTACT' && (
                    <p className="account-extra-contact">
                      {item.text} <a href={item.mailto}>Écrire à l’AMAP</a>
                    </p>
                  )}
                </div>

                {item.action === 'ORDER' && (
                  <Link href={item.href} className="btn btn-primary account-extra-btn">
                    Remplir mon contrat
                    <span className="sr-only"> — {item.label}</span>
                  </Link>
                )}

                {item.action === 'REOPENED' && (
                  <Link href={item.href} className="btn btn-primary account-extra-btn">
                    Corriger mon contrat
                    <span className="sr-only"> — {item.label}</span>
                  </Link>
                )}

                {item.action === 'PENDING' && item.href && (
                  <Link href={item.href} className="btn btn-secondary account-extra-btn">
                    Voir ma commande
                    <span className="sr-only"> — {item.label}</span>
                  </Link>
                )}

                {item.contract && (
                  <button
                    type="button"
                    className="btn btn-secondary account-extra-btn"
                    onClick={() => download(item)}
                    disabled={busySlug !== null}
                  >
                    {busySlug === item.slug ? 'Préparation du PDF…' : 'Télécharger mon contrat'}
                    <span className="sr-only"> — {item.label}</span>
                  </button>
                )}

                {item.action === 'INTEREST' && (
                  <button
                    type="button"
                    className="btn btn-primary account-extra-btn"
                    onClick={() => act(item, api.extraContracts.expressInterest, `${item.label} : demande enregistrée.`)}
                    disabled={busySlug !== null}
                  >
                    {busySlug === item.slug ? 'Demande en attente' : 'Je suis intéressé·e'}
                    <span className="sr-only"> — {item.label}</span>
                  </button>
                )}

                {item.action === 'WAITING' && (
                  <div className="account-extra-actions">
                    <button type="button" className="btn btn-secondary account-extra-btn" disabled>
                      {item.waiting}
                      <span className="sr-only"> — {item.label}</span>
                    </button>
                    <button
                      type="button"
                      className="account-extra-withdraw"
                      onClick={() => act(item, api.extraContracts.withdrawInterest, `${item.label} : demande retirée.`)}
                      disabled={busySlug !== null}
                    >
                      Retirer ma demande
                      <span className="sr-only"> — {item.label}</span>
                    </button>
                  </div>
                )}

                {item.order && (
                  <details className="account-extra-details">
                    <summary className="account-extra-details-head">
                      Détail par livraison
                      <span className="sr-only"> — {item.label}</span>
                    </summary>
                    <ExtraOrderDetail lines={item.order.lines} />
                  </details>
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
