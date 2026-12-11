'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '../../lib/api';
import ExtraSeasonModal from './ExtraSeasonModal';
import { SEASON_STATUS, count } from '../../lib/extraContractSeasons';

// Les saisons d'un contrat ; une nouvelle saison prend sa ferme.
export default function ExtraContractSeasons({ contract }) {
  const router = useRouter();
  const [seasons, setSeasons] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let current = true;
    api.extraContractSeasons.getAll()
      .then((response) => {
        if (current) setSeasons(response.data.seasons.filter((season) => season.contractId === contract.id));
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => { current = false; };
  }, [contract.id]);

  const closeModal = (created, _message, season) => {
    setCreating(false);
    if (created) router.push(`/admin/contrats/saisons/${season.id}`);
  };

  return (
    <section className="admin-panel admin-extra-seasons">
      <div className="admin-panel-head">
        <h2 className="admin-panel-title">Saisons</h2>
        {contract.producer ? (
          <button type="button" className="admin-btn-link" onClick={() => setCreating(true)}>
            Nouvelle saison
          </button>
        ) : (
          <span className="admin-cell-muted">Donnez d&apos;abord une ferme au contrat</span>
        )}
      </div>

      {loadError ? (
        <div className="form-alert">
          <span className="form-alert-dot" />
          <span className="form-alert-text">{loadError}</span>
        </div>
      ) : !seasons ? (
        <p className="admin-empty">Chargement…</p>
      ) : seasons.length === 0 ? (
        <p className="admin-empty">Aucune saison pour l&apos;instant.</p>
      ) : (
        <ul className="admin-season-list">
          {seasons.map((season) => {
            const status = SEASON_STATUS[season.status] ?? { label: season.status, tone: '' };

            return (
              <li key={season.id} className="admin-table-row admin-season-row">
                <div className="admin-season-name">
                  <span className="admin-cell-strong">{season.label}</span>
                  <span className="admin-cell-muted">{season.producer.name}</span>
                </div>
                <span><span className={`admin-badge ${status.tone}`}>{status.label}</span></span>
                <span className="admin-cell-muted">
                  {count(season.datesCount, 'date', 'dates')} · {count(season.productsCount, 'produit', 'produits')}
                  {' · '}{count(season.ordersCount, 'commande', 'commandes')}
                </span>
                <Link href={`/admin/contrats/saisons/${season.id}`} className="admin-btn-link">
                  Gérer<span className="sr-only"> — {season.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {creating && <ExtraSeasonModal season={null} contractId={contract.id} onClose={closeModal} />}
    </section>
  );
}
