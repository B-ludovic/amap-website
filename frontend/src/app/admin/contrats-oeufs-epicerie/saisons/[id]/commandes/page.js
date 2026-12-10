'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import api from '../../../../../../lib/api';
import { useModal } from '../../../../../../contexts/ModalContext';
import ExtraOrderModal from '../../../../../../components/admin/ExtraOrderModal';
import { dayMonthYear, phone } from '../../../../../../lib/format';
import {
  KIND_LABELS,
  ORDER_FILTERS,
  ORDER_STATUS,
  euroCents,
  filterOrders,
  orderCounts,
} from '../../../../../../lib/extraContractSeasons';
import '../../../../../../styles/admin/extra-contracts.css';
import '../../../../../../styles/admin/subscriptions.css';

export default function AdminExtraSeasonOrdersPage() {
  const { id } = useParams();
  const { showSuccess } = useModal();

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [filter, setFilter] = useState('PENDING');
  const [selectedId, setSelectedId] = useState(null);
  // Incrémenté pour relire les commandes après chaque décision.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api.extraContractSeasons.getOrders(id)
      .then((response) => {
        if (!current) return;
        setData(response.data);
        setLoadError(null);
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => { current = false; };
  }, [id, version]);

  const closeModal = (refresh, message) => {
    setSelectedId(null);
    if (message) showSuccess('Commande mise à jour', message);
    if (refresh) setVersion((value) => value + 1);
  };

  const back = (
    <Link href={`/admin/contrats-oeufs-epicerie/saisons/${id}`} className="admin-btn-link admin-season-back">
      ‹ {data?.season.label ?? 'Saison'}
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

  if (!data) {
    return <p className="admin-empty">Chargement…</p>;
  }

  const { season, orders } = data;
  const counts = orderCounts(orders);
  const rows = filterOrders(orders, filter);
  const selected = orders.find((order) => order.id === selectedId) ?? null;

  return (
    <div className="admin-extra">
      {back}

      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Commandes · {season.label}</h1>
          <p className="admin-title-lead">
            {KIND_LABELS[season.kind] ?? season.kind}. Accepter donne son numéro à la commande et envoie le
            contrat à l&apos;adhérent par email ; refuser le prévient sans motif, il peut en renvoyer une.
            Une commande dont une livraison est passée ne s&apos;accepte plus.
          </p>
        </div>
        <div className="admin-season-actions">
          <Link href={`/admin/contrats-oeufs-epicerie/saisons/${id}/recapitulatif`} className="admin-btn-link">
            Récapitulatif producteur
          </Link>
        </div>
      </div>

      <div className="admin-pills">
        {ORDER_FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`admin-pill ${filter === item.key ? 'admin-pill-active' : ''}`}
            onClick={() => setFilter(item.key)}
          >
            {item.label} ({counts[item.key]})
          </button>
        ))}
      </div>

      <section className="admin-panel admin-extra-panel">
        {rows.length === 0 ? (
          <p className="admin-empty">Aucune commande avec ce filtre.</p>
        ) : (
          <>
            <div className="admin-table-head admin-order-row" aria-hidden="true">
              <span>Adhérent</span>
              <span>Contact</span>
              <span>Envoyée le</span>
              <span>Total</span>
              <span>Statut</span>
              <span />
            </div>
            <ul className="admin-extra-list">
              {rows.map((order) => {
                const status = ORDER_STATUS[order.status] ?? { label: order.status, tone: '' };

                return (
                  <li key={order.id} className="admin-table-row admin-order-row">
                    <div className="admin-extra-person">
                      <span className="admin-cell-strong">{order.user.firstName} {order.user.lastName}</span>
                      {order.solidarity && <span className="admin-badge admin-badge-solidarity">Solidaire</span>}
                    </div>
                    <div className="admin-extra-contact admin-cell-muted">
                      <span>{order.user.email}</span>
                      <span>{phone(order.user.phone)}</span>
                    </div>
                    <span className="admin-cell-muted">{dayMonthYear(order.createdAt)}</span>
                    <span className="admin-order-total">{euroCents(order.totalCents)}</span>
                    <div className="admin-order-status">
                      <span className={`admin-badge ${status.tone}`}>{status.label}</span>
                      {order.number && <span className="admin-cell-muted admin-order-number">{order.number}</span>}
                      {order.pastDelivery && <span className="admin-badge admin-badge-red">Livraison passée</span>}
                    </div>
                    <button type="button" className="admin-btn-link" onClick={() => setSelectedId(order.id)}>
                      {order.status === 'PENDING' ? 'Traiter' : 'Voir'}
                      <span className="sr-only"> — {order.user.firstName} {order.user.lastName}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      {selected && <ExtraOrderModal key={selected.id} season={season} order={selected} onClose={closeModal} onChanged={() => setVersion((value) => value + 1)} />}
    </div>
  );
}
