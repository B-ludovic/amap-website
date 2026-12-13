'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import ExtraContractModal from '../../../components/admin/ExtraContractModal';
import { count } from '../../../lib/extraContractSeasons';
import { visibility } from '../../../lib/extraContractAdmin';
import '../../../styles/admin/extra-contracts.css';

export default function AdminContractsPage() {
  const router = useRouter();
  const { showError } = useModal();
  const [contracts, setContracts] = useState(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let current = true;
    api.extraContracts.getAll()
      .then((response) => {
        if (current) setContracts(response.data.contracts);
      })
      .catch((error) => {
        if (current) showError('Erreur', error.message);
      });
    return () => { current = false; };
  }, [showError]);

  const closeModal = (created, _message, contract) => {
    setCreating(false);
    if (created) router.push(`/admin/contrats/${contract.slug}`);
  };

  return (
    <div className="admin-extra">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Contrats</h1>
          <p className="admin-title-lead">
            Les contrats des fermes en plus des légumes : chacun avec sa ferme, ses saisons et les demandes
            des adhérents. Un contrat créé reste éteint tant que l&apos;équipe ne le montre pas.
          </p>
        </div>
        <button type="button" className="admin-btn-primary" onClick={() => setCreating(true)}>
          Nouveau contrat
        </button>
      </div>

      <section className="admin-panel">
        {!contracts ? (
          <p className="admin-empty">Chargement…</p>
        ) : contracts.length === 0 ? (
          <p className="admin-empty">Aucun contrat pour l&apos;instant.</p>
        ) : (
          <ul className="admin-season-list">
            {contracts.map((contract) => {
              const badge = visibility(contract.isVisible);

              return (
                <li key={contract.id} className="admin-table-row admin-contract-row">
                  <div className="admin-season-name">
                    <span className="admin-cell-strong">{contract.label}</span>
                    <span className="admin-cell-muted">
                      {contract.producer?.name ?? 'Sans ferme'} · {contract.numberPrefix}
                    </span>
                  </div>
                  <span><span className={`admin-badge ${badge.tone}`}>{badge.label}</span></span>
                  <span className="admin-cell-muted">
                    {count(contract.seasonsCount, 'saison', 'saisons')} · {count(contract.interested, 'demande en cours', 'demandes en cours')}
                  </span>
                  <Link href={`/admin/contrats/${contract.slug}`} className="admin-btn-link">
                    Gérer<span className="sr-only"> — {contract.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {creating && <ExtraContractModal contract={null} onClose={closeModal} />}
    </div>
  );
}
