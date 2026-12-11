'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import api from '../../../../lib/api';
import { useModal } from '../../../../contexts/ModalContext';
import ExtraContractModal from '../../../../components/admin/ExtraContractModal';
import ExtraContractSeasons from '../../../../components/admin/ExtraContractSeasons';
import ExtraContractInterests from '../../../../components/admin/ExtraContractInterests';
import { contractPage, visibility } from '../../../../lib/extraContractAdmin';
import '../../../../styles/admin/extra-contracts.css';

export default function AdminContractPage() {
  const { slug } = useParams();
  const router = useRouter();
  const { showSuccess, showError, showConfirm } = useModal();
  const [contract, setContract] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Incrémenté pour relire la fiche après un geste.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    api.extraContracts.getContract(slug)
      .then((response) => {
        if (current) setContract(response.data);
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => { current = false; };
  }, [slug, version]);

  const reload = () => setVersion((value) => value + 1);

  const run = async (action, success) => {
    setBusy(true);
    try {
      const response = await action();
      showSuccess('Contrat', success ?? response.message);
      return response;
    } catch (error) {
      showError('Erreur', error.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (!contract) {
    return (
      <div className="admin-extra">
        <Link href="/admin/contrats" className="admin-btn-link admin-season-back">‹ Contrats</Link>
        {loadError ? (
          <div className="form-alert">
            <span className="form-alert-dot" />
            <span className="form-alert-text">{loadError}</span>
          </div>
        ) : (
          <p className="admin-empty">Chargement…</p>
        )}
      </div>
    );
  }

  const badge = visibility(contract.isVisible);

  const toggle = () => {
    const montrer = !contract.isVisible;
    showConfirm(
      montrer ? 'Montrer aux adhérents' : 'Éteindre le contrat',
      montrer
        ? `« ${contract.label} » apparaîtra dans l’espace de chaque adhérent, avec le bouton pour dire son intérêt.`
        : `« ${contract.label} » disparaîtra de l’espace des adhérents. Rien n’est effacé : ses saisons, commandes et intérêts restent, et un adhérent garde la vue sur son contrat accepté.`,
      async () => {
        const response = await run(() => api.extraContracts.updateContract(contract.slug, { isVisible: montrer }),
          montrer ? 'Le contrat est montré aux adhérents.' : 'Le contrat est éteint.');
        if (response) reload();
      },
    );
  };

  const remove = () => showConfirm(
    'Supprimer le contrat',
    `« ${contract.label} » sera supprimé. Un contrat qui a des saisons ou des intérêts ne se supprime pas : il s’éteint.`,
    async () => {
      const response = await run(() => api.extraContracts.deleteContract(contract.slug));
      if (response) router.push('/admin/contrats');
    },
  );

  const closeModal = (saved) => {
    setEditing(false);
    if (saved) reload();
  };

  return (
    <div className="admin-extra">
      <Link href="/admin/contrats" className="admin-btn-link admin-season-back">‹ Contrats</Link>

      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">{contract.label}</h1>
          <p className="admin-title-lead">
            <span className={`admin-badge ${badge.tone}`}>{badge.label}</span>
          </p>
        </div>
        <div className="admin-season-head-actions">
          <button type="button" className="admin-btn-ghost" onClick={() => setEditing(true)} disabled={busy}>
            Modifier
          </button>
          <button
            type="button"
            className="admin-btn-ghost"
            onClick={toggle}
            disabled={busy || (contract.isVisible && Boolean(contract.openSeason))}
            aria-describedby={contract.isVisible && contract.openSeason ? 'contract-open-season' : undefined}
          >
            {contract.isVisible ? 'Éteindre' : 'Montrer aux adhérents'}
          </button>
          {contract.seasonsCount === 0 && (
            <button type="button" className="admin-btn-ghost" onClick={remove} disabled={busy}>
              Supprimer
            </button>
          )}
        </div>
      </div>

      {contract.isVisible && contract.openSeason && (
        <p id="contract-open-season" className="admin-field-hint">
          La saison « {contract.openSeason.label} » est ouverte aux commandes : fermez-la avant d&apos;éteindre le contrat.
        </p>
      )}

      <div className="admin-facts">
        <div>
          <span className="admin-field-label">Type de produits</span>
          <div className="admin-fact-value">{contract.productLabel}</div>
        </div>
        <div>
          <span className="admin-field-label">Ferme</span>
          <div className="admin-fact-value">{contract.producer?.name ?? 'Pas encore choisie'}</div>
        </div>
        <div>
          <span className="admin-field-label">Préfixe des numéros</span>
          <div className="admin-fact-value admin-fact-value-mono">{contract.numberPrefix}</div>
        </div>
        <div>
          <span className="admin-field-label">Page des adhérents</span>
          <div className="admin-fact-value admin-fact-value-mono">{contractPage(contract.slug)}</div>
        </div>
      </div>

      <ExtraContractSeasons contract={contract} />
      <ExtraContractInterests contract={contract} />

      {editing && <ExtraContractModal contract={contract} onClose={closeModal} />}
    </div>
  );
}
