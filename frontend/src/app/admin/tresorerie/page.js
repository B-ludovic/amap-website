'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import { euro, plural, MONTHS } from '../../../lib/format';
import '../../../styles/admin/treasury.css';

/* Mêmes libellés que sur la fiche d'abonnement : le chèque décrit un lieu — la
   pochette du trésorier, puis la ferme — et porte le même nom des deux côtés de
   l'administration. La remise se fait depuis la fiche du contrat. */
const CHEQUE_STATUS = {
  RECEIVED: { label: 'En main', tone: 'admin-badge-amber' },
  REMITTED: { label: 'Remis à la ferme', tone: 'admin-badge-green' },
  FAILED: { label: 'Rejeté', tone: 'admin-badge-red' },
  RETURNED: { label: 'Rendu', tone: '' }
};

/* « À traiter » ouvre la page : les chèques encore à remettre et les rejets.
   Les autres restent consultables sans encombrer la liste. */
const FILTERS = [
  { value: 'TODO', label: 'À traiter', match: (c) => c.status === 'RECEIVED' || c.status === 'FAILED' },
  { value: 'RECEIVED', label: 'En main', match: (c) => c.status === 'RECEIVED' },
  { value: 'REMITTED', label: 'Remis à la ferme', match: (c) => c.status === 'REMITTED' },
  { value: 'FAILED', label: 'Rejetés', match: (c) => c.status === 'FAILED' },
  { value: 'RETURNED', label: 'Rendus', match: (c) => c.status === 'RETURNED' },
  { value: 'ALL', label: 'Tous', match: () => true }
];

const monthKey = (value) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const monthLabel = (value) => {
  const date = new Date(value);
  return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
};

const totalOf = (cheques) => cheques.reduce((somme, cheque) => somme + cheque.amount, 0);

export default function AdminTreasuryPage() {
  const { showError } = useModal();

  const [cheques, setCheques] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('TODO');
  const [search, setSearch] = useState('');

  const charger = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.subscriptions.getTreasuryCheques();
      setCheques(response.data.cheques);
      setSummary(response.data.summary);
    } catch (error) {
      showError('Erreur', 'Impossible de charger les chèques.');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => { charger(); }, [charger]);

  const visibles = useMemo(() => {
    const test = FILTERS.find((f) => f.value === filter)?.match ?? (() => true);
    const terme = search.trim().toLowerCase();

    return cheques.filter((cheque) => (
      test(cheque)
      && (!terme
        || cheque.member.toLowerCase().includes(terme)
        || cheque.subscriptionNumber.toLowerCase().includes(terme)
        || (cheque.checkNumber ?? '').toLowerCase().includes(terme))
    ));
  }, [cheques, filter, search]);

  // Un groupe par mois d'encaissement : le mois écrit au dos du chèque.
  const mois = useMemo(() => {
    const groupes = new Map();
    for (const cheque of visibles) {
      const cle = monthKey(cheque.dueDate);
      if (!groupes.has(cle)) groupes.set(cle, { cle, label: monthLabel(cheque.dueDate), cheques: [] });
      groupes.get(cle).cheques.push(cheque);
    }
    return [...groupes.values()];
  }, [visibles]);

  const seau = (cle) => summary[cle] ?? { count: 0, amount: 0 };
  const enMain = seau('RECEIVED');
  const remis = seau('REMITTED');
  const rendus = seau('RETURNED');
  const rejetes = seau('FAILED');

  return (
    <div className="admin-treasury">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Trésorerie</h1>
          <p className="admin-title-lead">
            Les chèques des contrats, par mois d&apos;encaissement par la ferme.
          </p>
        </div>
      </div>

      <div className="admin-treasury-tiles">
        <div className="admin-treasury-tile">
          <span className="admin-treasury-tile-label">En main</span>
          <span className="admin-treasury-tile-value">{euro(enMain.amount)}</span>
          <span className="admin-treasury-tile-note">
            {enMain.count} {plural(enMain.count, 'chèque à remettre', 'chèques à remettre')}
          </span>
        </div>

        <div className="admin-treasury-tile">
          <span className="admin-treasury-tile-label">Remis à la ferme</span>
          <span className="admin-treasury-tile-value">{euro(remis.amount)}</span>
          <span className="admin-treasury-tile-note">
            {remis.count} {plural(remis.count, 'chèque remis', 'chèques remis')}
          </span>
        </div>

        <div className="admin-treasury-tile">
          <span className="admin-treasury-tile-label">Rendus</span>
          <span className="admin-treasury-tile-value">{euro(rendus.amount)}</span>
          <span className="admin-treasury-tile-note">
            {rendus.count} {plural(rendus.count, 'chèque rendu', 'chèques rendus')}
          </span>
        </div>
      </div>

      {rejetes.count > 0 && (
        <div className="admin-treasury-alert">
          <strong>{rejetes.count} {plural(rejetes.count, 'chèque rejeté', 'chèques rejetés')}</strong> pour {euro(rejetes.amount)}.
          Ces montants ne couvrent plus rien : les contrats concernés redeviennent dus d&apos;autant.
          <button type="button" className="admin-btn-link" onClick={() => setFilter('FAILED')}>
            Les afficher
          </button>
        </div>
      )}

      <div className="admin-toolbar-da">
        <label htmlFor="admin-treasury-search" className="sr-only">Rechercher un chèque</label>
        <input
          id="admin-treasury-search"
          type="text"
          className="admin-search-field"
          placeholder="Adhérent, n° de contrat, n° de chèque…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <label htmlFor="admin-treasury-filter" className="sr-only">Filtrer les chèques</label>
        <select
          id="admin-treasury-filter"
          className="admin-select"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          {FILTERS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>

        <span className="admin-toolbar-count">
          {visibles.length} {plural(visibles.length, 'chèque', 'chèques')} · {euro(totalOf(visibles))}
        </span>
      </div>

      <div className="admin-panel admin-treasury-table">
        <div className="admin-table-head">
          <span>Adhérent</span>
          <span className="admin-cell-right">Montant</span>
          <span className="admin-treasury-number-cell">Chèque</span>
          <span>État</span>
        </div>

        {loading ? (
          <p className="admin-empty">Chargement…</p>
        ) : mois.length === 0 ? (
          /* Deux vides différents : « le filtre ne trouve rien » et « rien n'a
             encore été saisi ». Servir le premier message le jour de la mise en
             service laisse croire à une panne de filtre. */
          <p className="admin-empty">
            {cheques.length === 0
              ? 'Aucun chèque enregistré pour l’instant. Ils apparaîtront ici dès qu’une remise sera saisie sur un abonnement.'
              : 'Aucun chèque ne correspond à ce filtre.'}
          </p>
        ) : (
          mois.map((groupe) => (
            <Fragment key={groupe.cle}>
              <div className="admin-treasury-month">
                <span className="admin-treasury-month-title">{groupe.label}</span>
                <span className="admin-treasury-month-total">
                  {groupe.cheques.length} {plural(groupe.cheques.length, 'chèque', 'chèques')} · {euro(totalOf(groupe.cheques))}
                </span>
              </div>

              {groupe.cheques.map((cheque) => {
                const etat = CHEQUE_STATUS[cheque.status] ?? { label: cheque.status, tone: '' };

                return (
                  <div key={cheque.id} className="admin-table-row">
                    <span className="admin-treasury-member">
                      <span className="admin-cell-strong">{cheque.member}</span>
                      <Link href="/admin/abonnements" className="admin-treasury-ref">
                        {cheque.subscriptionNumber}
                      </Link>
                    </span>

                    <span className="admin-treasury-amount">{euro(cheque.amount)}</span>

                    <span className="admin-treasury-number admin-treasury-number-cell">
                      {cheque.checkNumber ? `n° ${cheque.checkNumber}` : '—'}
                    </span>

                    <span>
                      <span className={`admin-badge ${etat.tone}`}>{etat.label}</span>
                    </span>
                  </div>
                );
              })}
            </Fragment>
          ))
        )}
      </div>
    </div>
  );
}
