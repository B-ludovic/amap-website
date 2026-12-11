'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import { euro, plural } from '../../../lib/format';
import {
  contractOptions,
  STATE_FILTERS,
  byMonth,
  filterRows,
  inContract,
  paymentLabel,
  rowState,
  seasonsToRemit,
  totalOf,
  totals,
  treasuryRows,
} from '../../../lib/treasury';
import '../../../styles/admin/treasury.css';

/* Mêmes libellés que sur les fiches, où se fait le pointage : la fiche
   d'abonnement pour les légumes, celle de la commande pour l'épicerie. Seule la
   remise des chèques épicerie en main se fait d'ici, saison par saison. */
export default function AdminTreasuryPage() {
  const { showConfirm, showError, showSuccess } = useModal();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [contract, setContract] = useState('ALL');
  const [filter, setFilter] = useState('TODO');
  const [search, setSearch] = useState('');

  const charger = useCallback(async () => {
    setLoading(true);
    try {
      const [legumes, annexes] = await Promise.all([
        api.subscriptions.getTreasuryCheques(),
        api.extraContractSeasons.getPayments(),
      ]);
      setRows(treasuryRows(legumes.data.cheques, annexes.data.payments));
    } catch (error) {
      showError('Erreur', 'Impossible de charger les chèques.');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => { charger(); }, [charger]);

  const contrats = useMemo(() => contractOptions(rows), [rows]);
  const duContrat = useMemo(() => inContract(rows, contract), [rows, contract]);
  const visibles = useMemo(() => filterRows(duContrat, filter, search), [duContrat, filter, search]);
  const mois = useMemo(() => byMonth(visibles), [visibles]);
  const remises = useMemo(() => (contract === 'LEGUMES' ? [] : seasonsToRemit(duContrat)), [duContrat, contract]);

  const summary = totals(duContrat);
  const seau = (method, status) => summary[method][status] ?? { count: 0, amount: 0 };
  const enMain = seau('CHEQUE', 'RECEIVED');
  const remis = seau('CHEQUE', 'REMITTED');
  const attendus = seau('TRANSFER', 'EXPECTED');
  const recus = seau('TRANSFER', 'RECEIVED');
  const chequesAttendus = seau('CHEQUE', 'EXPECTED');
  const rejetes = seau('CHEQUE', 'FAILED');
  const manquants = seau('TRANSFER', 'FAILED');
  const avecAttendus = contract !== 'LEGUMES';

  const remettre = ({ season, count, amount }) => showConfirm(
    'Remis à la ferme',
    `${count} ${plural(count, 'chèque', 'chèques')} de la saison ${season.label}, pour ${euro(amount)}, ${plural(count, 'sera marqué remis', 'seront marqués remis')} à la ferme.`,
    async () => {
      setBusy(true);
      try {
        const response = await api.extraContractSeasons.remitCheques(season.id);
        const remisCount = response.data.count;
        showSuccess('Remise enregistrée', `${remisCount} ${plural(remisCount, 'chèque remis', 'chèques remis')} à la ferme.`);
      } catch (error) {
        showError('Erreur', error.message);
      } finally {
        setBusy(false);
        charger();
      }
    }
  );

  return (
    <div className="admin-treasury">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Trésorerie</h1>
          <p className="admin-title-lead">
            Les chèques et virements des contrats, par mois d&apos;encaissement par la ferme.
          </p>
        </div>
      </div>

      <div className={`admin-treasury-tiles${avecAttendus ? ' is-five' : ''}`}>
        {avecAttendus && (
          <div className="admin-treasury-tile">
            <span className="admin-treasury-tile-label">Chèques attendus</span>
            <span className="admin-treasury-tile-value">{euro(chequesAttendus.amount)}</span>
            <span className="admin-treasury-tile-note">
              {chequesAttendus.count} {plural(chequesAttendus.count, 'chèque à recevoir', 'chèques à recevoir')}
            </span>
          </div>
        )}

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
          <span className="admin-treasury-tile-label">Virements attendus</span>
          <span className="admin-treasury-tile-value">{euro(attendus.amount)}</span>
          <span className="admin-treasury-tile-note">
            {attendus.count} {plural(attendus.count, 'virement à venir', 'virements à venir')}
          </span>
        </div>

        <div className="admin-treasury-tile">
          <span className="admin-treasury-tile-label">Virements reçus</span>
          <span className="admin-treasury-tile-value">{euro(recus.amount)}</span>
          <span className="admin-treasury-tile-note">
            {recus.count} {plural(recus.count, 'virement reçu', 'virements reçus')}
          </span>
        </div>
      </div>

      {rejetes.count + manquants.count > 0 && (
        <div className="admin-treasury-alert">
          <strong>
            {[
              rejetes.count > 0 && `${rejetes.count} ${plural(rejetes.count, 'chèque rejeté', 'chèques rejetés')}`,
              manquants.count > 0 && `${manquants.count} ${plural(manquants.count, 'virement manquant', 'virements manquants')}`
            ].filter(Boolean).join(' et ')}
          </strong> pour {euro(rejetes.amount + manquants.amount)}.
          Ces montants ne couvrent plus rien : les contrats concernés redeviennent dus d&apos;autant.
          <button type="button" className="admin-btn-link" onClick={() => setFilter('FAILED')}>
            Les afficher
          </button>
        </div>
      )}

      {remises.length > 0 && (
        <div className="admin-treasury-remits">
          {remises.map((remise) => (
            <div key={remise.season.id} className="admin-treasury-remit">
              <span className="admin-treasury-remit-text">
                <span className="admin-cell-strong">
                  {remise.season.label} · ordre « {remise.season.chequePayee} »
                </span>
                <span className="admin-treasury-remit-note">
                  {remise.count} {plural(remise.count, 'chèque en main', 'chèques en main')} · {euro(remise.amount)}
                </span>
              </span>
              <button type="button" className="admin-btn-primary" onClick={() => remettre(remise)} disabled={busy}>
                Remis à la ferme ({remise.count})
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="admin-toolbar-da">
        <label htmlFor="admin-treasury-search" className="sr-only">Rechercher un règlement</label>
        <input
          id="admin-treasury-search"
          type="text"
          className="admin-search-field"
          placeholder="Adhérent, n° de contrat, n° de chèque…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <label htmlFor="admin-treasury-contract" className="sr-only">Filtrer par contrat</label>
        <select
          id="admin-treasury-contract"
          className="admin-select"
          value={contract}
          onChange={(event) => setContract(event.target.value)}
        >
          {contrats.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>

        <label htmlFor="admin-treasury-filter" className="sr-only">Filtrer les règlements</label>
        <select
          id="admin-treasury-filter"
          className="admin-select"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          {STATE_FILTERS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>

        <span className="admin-toolbar-count">
          {visibles.length} {plural(visibles.length, 'règlement', 'règlements')} · {euro(totalOf(visibles))}
        </span>
      </div>

      <div className="admin-panel admin-treasury-table">
        <div className="admin-table-head">
          <span>Adhérent</span>
          <span className="admin-cell-right">Montant</span>
          <span className="admin-treasury-number-cell">Règlement</span>
          <span>État</span>
        </div>

        {loading ? (
          <p className="admin-empty">Chargement…</p>
        ) : mois.length === 0 ? (
          /* Deux vides différents : « le filtre ne trouve rien » et « rien n'a
             encore été saisi ». Servir le premier message le jour de la mise en
             service laisse croire à une panne de filtre. */
          <p className="admin-empty">
            {rows.length === 0
              ? 'Aucun règlement enregistré pour l’instant. Ils apparaîtront ici dès qu’une remise de chèques ou un échéancier de virements sera saisi sur un abonnement, ou qu’une commande épicerie sera acceptée.'
              : 'Aucun règlement ne correspond à ce filtre.'}
          </p>
        ) : (
          mois.map((groupe) => (
            <Fragment key={groupe.cle}>
              <div className="admin-treasury-month">
                <span className="admin-treasury-month-title">{groupe.label}</span>
                <span className="admin-treasury-month-total">
                  {groupe.rows.length} {plural(groupe.rows.length, 'règlement', 'règlements')} · {euro(totalOf(groupe.rows))}
                </span>
              </div>

              {groupe.rows.map((row) => {
                const etat = rowState(row);

                return (
                  <div key={row.id} className="admin-table-row">
                    <span className="admin-treasury-member">
                      <span className="admin-cell-strong">{row.member}</span>
                      <Link href={row.href} className="admin-treasury-ref">
                        {row.ref}
                      </Link>
                    </span>

                    <span className="admin-treasury-amount">{euro(row.amount)}</span>

                    <span className="admin-treasury-number admin-treasury-number-cell">
                      {paymentLabel(row)}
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
