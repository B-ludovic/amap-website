'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronDown, ChevronUp } from 'lucide-react';
import api from '../../../../../lib/api';
import { useModal } from '../../../../../contexts/ModalContext';
import ExtraSeasonModal from '../../../../../components/admin/ExtraSeasonModal';
import ExtraSeasonDateModal from '../../../../../components/admin/ExtraSeasonDateModal';
import ExtraSeasonProductModal from '../../../../../components/admin/ExtraSeasonProductModal';
import { dayMonth, dayMonthYearLong } from '../../../../../lib/format';
import {
  KIND_LABELS,
  SEASON_STATUS,
  count,
  deliveryDay,
  euroCents,
  groupByFamily,
  moveWithinFamily,
} from '../../../../../lib/extraContractSeasons';
import '../../../../../styles/admin/extra-contracts.css';

function paymentTerms(season) {
  if (season.maxPaymentCount < 2) return 'en 1 fois';
  const second = season.dates.find((date) => date.id === season.secondPaymentDateId);
  return second ? `en 1 à 2 fois, le 2e à la livraison du ${dayMonth(second.date)}` : 'en 1 à 2 fois';
}

export default function AdminExtraSeasonPage() {
  const { id } = useParams();
  const { showSuccess, showError, showConfirm } = useModal();

  const [season, setSeason] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  // Incrémenté pour relire la saison après chaque écriture.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api.extraContractSeasons.getOne(id)
      .then((response) => {
        if (!current) return;
        setSeason(response.data);
        setLoadError(null);
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => { current = false; };
  }, [id, version]);

  const reload = () => setVersion((value) => value + 1);

  const closeModal = (refresh, message) => {
    setModal(null);
    if (refresh) {
      showSuccess('Saison mise à jour', message);
      reload();
    }
  };

  const run = async (action, { quiet = false } = {}) => {
    setBusy(true);
    try {
      const response = await action();
      if (!quiet) showSuccess('Saison mise à jour', response.message);
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
      reload();
    }
  };

  const changeStatus = (status) => showConfirm(
    status === 'OPEN' ? 'Ouvrir la saison aux commandes ?' : 'Fermer la saison aux commandes ?',
    status === 'OPEN'
      ? 'Une seule saison par contrat peut être ouverte à la fois.'
      : 'Plus aucune commande ne pourra être envoyée ; celles déjà envoyées restent.',
    () => run(() => api.extraContractSeasons.setStatus(season.id, status))
  );

  const removeDate = (date) => showConfirm(
    `Retirer la livraison du ${dayMonthYearLong(date.date)} ?`,
    'Aucune commande ne porte sur cette date.',
    () => run(() => api.extraContractSeasons.deleteDate(season.id, date.id))
  );

  const removeProduct = (product) => showConfirm(
    `Retirer « ${product.label} » ?`,
    'Aucune commande ne porte sur ce produit.',
    () => run(() => api.extraContractSeasons.deleteProduct(season.id, product.id))
  );

  const move = (product, direction) => {
    const productIds = moveWithinFamily(season.products, product.id, direction);
    if (productIds) run(() => api.extraContractSeasons.reorderProducts(season.id, productIds), { quiet: true });
  };

  if (loadError) {
    return (
      <div className="admin-extra">
        <Link href="/admin/contrats-oeufs-epicerie" className="admin-btn-link admin-season-back">‹ Œufs et épicerie</Link>
        <div className="form-alert">
          <span className="form-alert-dot" />
          <span className="form-alert-text">{loadError}</span>
        </div>
      </div>
    );
  }

  if (!season) {
    return <p className="admin-empty">Chargement…</p>;
  }

  const status = SEASON_STATUS[season.status] ?? { label: season.status, tone: '' };
  const groups = groupByFamily(season.products);
  const families = [...new Set(season.products.map((product) => product.family).filter(Boolean))];

  return (
    <div className="admin-extra">
      <Link href="/admin/contrats-oeufs-epicerie" className="admin-btn-link admin-season-back">‹ Œufs et épicerie</Link>

      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">{season.label}</h1>
          <p className="admin-title-lead">
            {KIND_LABELS[season.kind] ?? season.kind} · {season.producer.name} · règlements à l&apos;ordre
            de « {season.chequePayee} », {paymentTerms(season)}. Un nouveau prix vaut pour les
            commandes envoyées ensuite ; une date ou un produit déjà commandé ne se retire plus.
          </p>
        </div>
        <div className="admin-season-actions">
          <span className={`admin-badge ${status.tone}`}>{status.label}</span>
          <Link href={`/admin/contrats-oeufs-epicerie/saisons/${season.id}/commandes`} className="admin-btn-link">
            Commandes
          </Link>
          <Link href={`/admin/contrats-oeufs-epicerie/saisons/${season.id}/recapitulatif`} className="admin-btn-link">
            Récapitulatif
          </Link>
          <button type="button" className="admin-btn-ghost" onClick={() => setModal({ type: 'season' })} disabled={busy}>
            Modifier
          </button>
          {season.status === 'OPEN' ? (
            <button type="button" className="admin-btn-ghost" onClick={() => changeStatus('CLOSED')} disabled={busy}>
              Fermer aux commandes
            </button>
          ) : (
            <button type="button" className="admin-btn-primary" onClick={() => changeStatus('OPEN')} disabled={busy}>
              {season.status === 'CLOSED' ? 'Rouvrir aux commandes' : 'Ouvrir aux commandes'}
            </button>
          )}
        </div>
      </div>

      <section className="admin-panel admin-extra-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Dates de livraison</h2>
          <div className="admin-season-head-actions">
            <span className="admin-extra-count">{count(season.dates.length, 'date', 'dates')}</span>
            <button type="button" className="admin-btn-link" onClick={() => setModal({ type: 'date' })} disabled={busy}>
              Ajouter une date
            </button>
          </div>
        </div>

        {season.dates.length === 0 ? (
          <p className="admin-empty">Aucune date pour l&apos;instant.</p>
        ) : (
          <ul className="admin-season-list">
            {season.dates.map((date) => (
              <li key={date.id} className="admin-table-row admin-season-date">
                <span className="admin-cell-strong">{deliveryDay(date.date)}</span>
                <span>{date.ordered && <span className="admin-badge admin-badge-amber">Commandée</span>}</span>
                <span className="admin-season-row-actions">
                  <button
                    type="button"
                    className="admin-btn-link"
                    onClick={() => setModal({ type: 'date', item: date })}
                    disabled={busy}
                  >
                    Déplacer<span className="sr-only"> la livraison du {dayMonthYearLong(date.date)}</span>
                  </button>
                  {!date.ordered && (
                    <button type="button" className="admin-btn-link admin-btn-link-delete" onClick={() => removeDate(date)} disabled={busy}>
                      Retirer<span className="sr-only"> la livraison du {dayMonthYearLong(date.date)}</span>
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-panel admin-extra-panel">
        <div className="admin-panel-head">
          <h2 className="admin-panel-title">Produits</h2>
          <div className="admin-season-head-actions">
            <span className="admin-extra-count">{count(season.products.length, 'produit', 'produits')}</span>
            <button type="button" className="admin-btn-link" onClick={() => setModal({ type: 'product' })} disabled={busy}>
              Ajouter un produit
            </button>
          </div>
        </div>

        {groups.length === 0 ? (
          <p className="admin-empty">Aucun produit pour l&apos;instant.</p>
        ) : (
          groups.map((group, groupIndex) => (
            <div key={`${groupIndex}-${group.family}`} className="admin-season-family">
              <h3 className="admin-mono-label admin-season-family-title">{group.family ?? 'Sans famille'}</h3>
              <ul className="admin-season-list">
                {group.products.map((product, index) => (
                  <li key={product.id} className="admin-table-row admin-season-product">
                    <div className="admin-season-product-text">
                      <span className="admin-cell-strong">{product.label}</span>
                      {product.description && <span className="admin-cell-muted">{product.description}</span>}
                    </div>
                    <span>{product.ordered && <span className="admin-badge admin-badge-amber">Commandé</span>}</span>
                    <span className="admin-season-price">{euroCents(product.unitPriceCents)}</span>
                    <span className="admin-season-row-actions">
                      <button
                        type="button"
                        className="admin-season-move"
                        onClick={() => move(product, -1)}
                        disabled={busy || index === 0}
                        aria-label={`Monter « ${product.label} » dans sa famille`}
                      >
                        <ChevronUp size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="admin-season-move"
                        onClick={() => move(product, 1)}
                        disabled={busy || index === group.products.length - 1}
                        aria-label={`Descendre « ${product.label} » dans sa famille`}
                      >
                        <ChevronDown size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="admin-btn-link"
                        onClick={() => setModal({ type: 'product', item: product })}
                        disabled={busy}
                      >
                        Modifier<span className="sr-only"> « {product.label} »</span>
                      </button>
                      {!product.ordered && (
                        <button
                          type="button"
                          className="admin-btn-link admin-btn-link-delete"
                          onClick={() => removeProduct(product)}
                          disabled={busy}
                        >
                          Retirer<span className="sr-only"> « {product.label} »</span>
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      {modal?.type === 'season' && <ExtraSeasonModal season={season} onClose={closeModal} />}
      {modal?.type === 'date' && <ExtraSeasonDateModal season={season} date={modal.item} onClose={closeModal} />}
      {modal?.type === 'product' && (
        <ExtraSeasonProductModal season={season} product={modal.item} families={families} onClose={closeModal} />
      )}
    </div>
  );
}
