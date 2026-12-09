'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import api from '../../../../../../lib/api';
import { useModal } from '../../../../../../contexts/ModalContext';
import {
  KIND_LABELS,
  count,
  deliveryDay,
  deliverySheets,
  euroCents,
} from '../../../../../../lib/extraContractSeasons';
import '../../../../../../styles/admin/extra-contracts.css';

export default function AdminExtraSeasonSummaryPage() {
  const { id } = useParams();
  const { showError } = useModal();

  const [summary, setSummary] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let current = true;
    api.extraContractSeasons.getSummary(id)
      .then((response) => {
        if (!current) return;
        setSummary(response.data);
        setLoadError(null);
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => { current = false; };
  }, [id]);

  const download = async () => {
    setDownloading(true);
    try {
      await api.extraContractSeasons.exportSummary(id);
    } catch (error) {
      showError('Export impossible', error.message);
    } finally {
      setDownloading(false);
    }
  };

  const back = (
    <Link href={`/admin/contrats-oeufs-epicerie/saisons/${id}`} className="admin-btn-link admin-season-back">
      ‹ {summary?.season.label ?? 'Saison'}
    </Link>
  );

  if (loadError) {
    return (
      <div className="admin-extra">
        {back}
        <div className="form-alert">
          <span className="form-alert-dot" />
          <span className="form-alert-text">{loadError}</span>
        </div>
      </div>
    );
  }

  if (!summary) {
    return <p className="admin-empty">Chargement…</p>;
  }

  const { season, acceptedCount, pendingCount, totalCents } = summary;

  return (
    <div className="admin-extra">
      {back}

      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Récapitulatif · {season.label}</h1>
          <p className="admin-title-lead">
            {KIND_LABELS[season.kind] ?? season.kind} · {season.producer.name}. Ce que le producteur livre à chaque
            date pour les commandes acceptées, au prix de chaque commande :{' '}
            {count(acceptedCount, 'commande acceptée', 'commandes acceptées')}
            {pendingCount > 0 && `, ${count(pendingCount, 'commande en attente non comptée', 'commandes en attente non comptées')}`}.
          </p>
        </div>
        <div className="admin-season-actions">
          <span className="admin-extra-count">Total {euroCents(totalCents)}</span>
          <Link href={`/admin/contrats-oeufs-epicerie/saisons/${id}/commandes`} className="admin-btn-link">
            Commandes
          </Link>
          <button type="button" className="admin-btn-primary" onClick={download} disabled={downloading}>
            Télécharger le CSV
          </button>
        </div>
      </div>

      {deliverySheets(summary).map((sheet) => (
        <section key={sheet.id} className="admin-panel admin-extra-panel">
          <div className="admin-panel-head">
            <h2 className="admin-panel-title">{deliveryDay(sheet.date)}</h2>
            <span className="admin-extra-count">{euroCents(sheet.totalCents)}</span>
          </div>

          {sheet.lines.length === 0 ? (
            <p className="admin-empty">Rien de commandé pour cette livraison.</p>
          ) : (
            <>
              <div className="admin-table-head admin-summary-line admin-summary-head" aria-hidden="true">
                <span>Produit</span>
                <span>Quantité</span>
                <span>Montant</span>
              </div>
              <ul className="admin-season-list">
                {sheet.lines.map((line) => (
                  <li key={line.id} className="admin-table-row admin-summary-line">
                    <span className="admin-order-line-label">
                      {line.family && <span className="admin-cell-muted">{line.family} · </span>}
                      <span className="admin-cell-strong">{line.label}</span>
                    </span>
                    <span className="admin-summary-quantity">{line.quantity}</span>
                    <span className="admin-season-price">{euroCents(line.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ))}
    </div>
  );
}
