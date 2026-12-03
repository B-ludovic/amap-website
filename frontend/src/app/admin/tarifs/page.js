'use client';

import { useCallback, useEffect, useState } from 'react';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import PricingGridModal from '../../../components/admin/PricingGridModal';
import PricingGridRemoveModal from '../../../components/admin/PricingGridRemoveModal';
import PricingFormulasTable from '../../../components/admin/PricingFormulasTable';
import { dayMonthYearLong, euro, plural } from '../../../lib/format';
import '../../../styles/admin/pricing.css';

const contrats = (n) => `${n} ${plural(n, 'contrat', 'contrats')}`;
const demandes = (n) => `${n} ${plural(n, 'demande', 'demandes')}`;

// « 2 contrats et 1 demande » : ce qui empêche de retirer une grille.
const usages = (grid) => [
  grid.subscriptionsCount > 0 && contrats(grid.subscriptionsCount),
  grid.requestsCount > 0 && demandes(grid.requestsCount)
].filter(Boolean).join(' et ');

function WeeklyPrices({ grid }) {
  return (
    <dl className="admin-pricing-weekly">
      <div>
        <dt className="admin-mono-label">Petit panier</dt>
        <dd>{euro(grid.smallWeeklyPrice)} <span className="admin-pricing-unit">/ semaine</span></dd>
      </div>
      <div>
        <dt className="admin-mono-label">Grand panier</dt>
        <dd>{euro(grid.largeWeeklyPrice)} <span className="admin-pricing-unit">/ semaine</span></dd>
      </div>
    </dl>
  );
}

export default function AdminTarifsPage() {
  const { showSuccess } = useModal();

  const [grids, setGrids] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);

  const load = useCallback(() => api.pricingGrids.getAll()
    .then((response) => {
      setGrids(response.data.grids);
      setLoadError(null);
    })
    .catch((error) => setLoadError(error.message || 'Impossible de charger les tarifs.'))
    .finally(() => setLoading(false)), []);

  useEffect(() => {
    load();
  }, [load]);

  const closeModal = (setter) => (shouldRefresh, message) => {
    setter(null);
    if (shouldRefresh) {
      showSuccess('Tarifs mis à jour', message);
      load();
    }
  };

  // L'API rend les grilles de la plus récente à la plus ancienne.
  const current = grids.find((grid) => grid.status === 'CURRENT');
  const upcoming = grids.filter((grid) => grid.status === 'UPCOMING').reverse();
  const past = grids.filter((grid) => grid.status === 'PAST');
  const origin = grids.at(-1);

  const previousOf = (grid) => grids[grids.indexOf(grid) + 1];
  const nextOf = (grid) => grids[grids.indexOf(grid) - 1];
  const dayBefore = (grid) => new Date(new Date(grid.effectiveFrom).getTime() - 1);
  const since = (grid) => (grid === origin ? 'Prix d\'origine' : `En vigueur depuis le ${dayMonthYearLong(grid.effectiveFrom)}`);

  return (
    <div className="admin-pricing">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Tarifs</h1>
          <p className="admin-title-lead">
            Prix du panier par semaine. De nouveaux prix valent pour les contrats qui commencent
            à partir de leur date d&apos;effet, y compris ceux demandés dès aujourd&apos;hui. Une
            demande d&apos;abonnement déjà envoyée garde les prix affichés à son envoi, et un
            contrat déjà créé garde les siens.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn-primary"
          onClick={() => setCreating(true)}
          disabled={!current}
        >
          Programmer de nouveaux prix
        </button>
      </div>

      {loading ? (
        <p className="admin-empty">Chargement…</p>
      ) : loadError ? (
        <div className="form-alert">
          <span className="form-alert-dot" />
          <span className="form-alert-text">{loadError}</span>
        </div>
      ) : (
        <>
          {current && (
            <section className="admin-panel">
              <div className="admin-panel-head">
                <h2 className="admin-panel-title">Prix en vigueur</h2>
                <span className="admin-cell-mono">
                  {since(current)} · {contrats(current.subscriptionsCount)}
                </span>
              </div>
              <div className="admin-panel-body">
                <WeeklyPrices grid={current} />
              </div>
              <PricingFormulasTable formulas={current.formulas} />
            </section>
          )}

          {upcoming.map((grid) => (
            <section key={grid.id} className="admin-panel">
              <div className="admin-panel-head">
                <h2 className="admin-panel-title">
                  À partir du {dayMonthYearLong(grid.effectiveFrom)}
                </h2>
                <div className="admin-pricing-head-actions">
                  <span className="admin-badge admin-badge-amber">À venir</span>
                  {grid.subscriptionsCount === 0 && grid.requestsCount === 0 ? (
                    <button
                      type="button"
                      className="admin-btn-link admin-btn-link-delete"
                      onClick={() => setRemoving(grid)}
                    >
                      Retirer
                    </button>
                  ) : (
                    <span className="admin-cell-mono">
                      déjà utilisés par {usages(grid)}
                    </span>
                  )}
                </div>
              </div>
              <div className="admin-panel-body">
                <WeeklyPrices grid={grid} />
              </div>
              <PricingFormulasTable formulas={grid.formulas} before={previousOf(grid)?.formulas} />
            </section>
          ))}

          {past.length > 0 && (
            <section className="admin-panel">
              <div className="admin-panel-head">
                <h2 className="admin-panel-title">Historique</h2>
              </div>
              <div className="admin-pricing-history">
                <div className="admin-table-head">
                  <span>Période</span>
                  <span className="admin-cell-right">Petit panier</span>
                  <span className="admin-cell-right">Grand panier</span>
                  <span className="admin-cell-right">Contrats</span>
                </div>
                {past.map((grid) => (
                  <div key={grid.id} className="admin-table-row">
                    <span className="admin-cell-muted">
                      {grid === origin
                        ? `Jusqu'au ${dayMonthYearLong(dayBefore(nextOf(grid)))}`
                        : `Du ${dayMonthYearLong(grid.effectiveFrom)} au ${dayMonthYearLong(dayBefore(nextOf(grid)))}`}
                    </span>
                    <span className="admin-pricing-amount">{euro(grid.smallWeeklyPrice)}</span>
                    <span className="admin-pricing-amount">{euro(grid.largeWeeklyPrice)}</span>
                    <span className="admin-cell-mono admin-cell-right">{grid.subscriptionsCount}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {creating && <PricingGridModal current={current} onClose={closeModal(setCreating)} />}
      {removing && <PricingGridRemoveModal grid={removing} onClose={closeModal(setRemoving)} />}
    </div>
  );
}
