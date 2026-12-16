'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, ShieldAlert, AlertCircle } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import api from '../../../lib/api';
import logger from '../../../lib/logger';
import AdminPagination from '../../../components/admin/AdminPagination';
import { numericDate, time } from '../../../lib/format';
import { formatDetails, targetOf } from '../../../lib/auditLog';
import '../../../styles/admin/components.css';
import '../../../styles/admin/dashboard.css';
import '../../../styles/admin/layout.css';
import '../../../styles/admin/journal.css';

const ACTION_LABELS = {
  DELETE_USER:                  'Suppression utilisateur',
  CHANGE_USER_ROLE:             'Changement de rôle',
  FAILED_ACCOUNT_REAUTH:        'Mot de passe refusé (compte)',
  FAILED_LOGIN:                 'Connexion refusée',
  ADMIN_LOGIN:                  'Connexion administrateur',
  TOTP_ENABLED:                 'Double authentification activée',
  TOTP_DISABLED:                'Double authentification retirée',
  FAILED_TOTP:                  'Code de vérification refusé',
  TOTP_RECOVERY_CODE_USED:      'Code de secours utilisé',
  TOTP_RESET_BY_ADMIN:          'Double authentification retirée par un admin',
  CREATE_PRODUCER:              'Ajout producteur',
  DELETE_PRODUCER:              'Suppression producteur',
  CREATE_PRODUCT:               'Ajout produit',
  DELETE_PRODUCT:               'Suppression produit',
  DELETE_CONTACT_MESSAGE:       'Suppression message',
  DELETE_EXAMPLES:              'Suppression exemples',
  APPROVE_SUBSCRIPTION_REQUEST: 'Validation demande abonnement',
  REJECT_SUBSCRIPTION_REQUEST:  'Refus demande abonnement',
  CANCEL_SUBSCRIPTION:          'Annulation abonnement',
  UPDATE_SUBSCRIPTION_STATUS:   'Mise à jour abonnement',
  EXPORT_SUBSCRIPTIONS:         'Export abonnements',
  RECORD_TRANSFER_SCHEDULE:     'Échéancier de virements enregistré',
  RETENTION_JOB_RUN:            'Passage de rétention',
  RETENTION_JOB_FAILED:         'Rétention interrompue',
  CREATE_PRODUCER_ACCESS_REQUEST:    'Demande d\'accès producteur',
  FAILED_PRODUCER_ACCESS_REQUEST:    'Demande d\'accès écartée au dépôt',
  APPROVE_PRODUCER_ACCESS_REQUEST:   'Accès producteur accordé',
  FAILED_PRODUCER_ACCESS_APPROVAL:   'Échec de l\'accord d\'accès',
  REJECT_PRODUCER_ACCESS_REQUEST:    'Accès producteur refusé',
  FAILED_PRODUCER_ACCESS_REJECTION:  'Échec du refus d\'accès',
  REVOKE_PRODUCER_ACCESS:            'Accès producteur révoqué',
  FAILED_PRODUCER_ACCESS_REVOCATION: 'Échec de la révocation',
  RESTORE_PRODUCER_ACCESS:           'Accès producteur rétabli',
  REOPEN_PRODUCER_ACCESS_REQUEST:    'Demande d\'accès rouverte',
  FAILED_PRODUCER_APPROVAL_EMAIL:    'Email d\'accord non envoyé',
  FAILED_PRODUCER_REJECTION_EMAIL:   'Email de refus non envoyé',
  FAILED_PRODUCER_SCOPE_CHECK:       'Producteur hors de sa ferme',
  FAILED_PRODUCER_SPACE_WRITE:       'Écriture du producteur refusée',
  FAILED_PRODUCER_ADMIN_WRITE:       'Geste admin refusé (producteur)',
  REQUEST_PRODUCT_DELETION:          'Demande de suppression produit',
  CREATE_PRICING_GRID:               'Nouveaux prix du panier',
  DELETE_PRICING_GRID:               'Grille tarifaire retirée',
  FAILED_PRICING_GRID_WRITE:         'Grille tarifaire refusée',
  CREATE_EXTRA_CONTRACT:             'Contrat créé',
  UPDATE_EXTRA_CONTRACT:             'Contrat modifié',
  DELETE_EXTRA_CONTRACT:             'Contrat supprimé',
  CREATE_EXTRA_CONTRACT_SEASON:      'Saison créée (autres contrats)',
  UPDATE_EXTRA_CONTRACT_SEASON:      'Saison modifiée (autres contrats)',
  OPEN_EXTRA_CONTRACT_SEASON:        'Saison ouverte aux commandes',
  CLOSE_EXTRA_CONTRACT_SEASON:       'Saison fermée aux commandes',
  CREATE_EXTRA_CONTRACT_DATE:        'Date de livraison ajoutée',
  UPDATE_EXTRA_CONTRACT_DATE:        'Date de livraison déplacée',
  DELETE_EXTRA_CONTRACT_DATE:        'Date de livraison retirée',
  CREATE_EXTRA_CONTRACT_PRODUCT:     'Produit de saison ajouté',
  UPDATE_EXTRA_CONTRACT_PRODUCT:     'Produit de saison modifié',
  DELETE_EXTRA_CONTRACT_PRODUCT:     'Produit de saison retiré',
  ACCEPT_EXTRA_CONTRACT_ORDER:       'Commande acceptée (autres contrats)',
  REJECT_EXTRA_CONTRACT_ORDER:       'Commande refusée (autres contrats)',
  ACCEPT_EXTRA_CONTRACT_REQUEST:     'Demande acceptée (autres contrats)',
  REJECT_EXTRA_CONTRACT_REQUEST:     'Demande refusée (autres contrats)',
  SIGN_EXTRA_CONTRACT_ORDER:         'Contrat signé (autres contrats)',
  UPDATE_EXTRA_CONTRACT_PAYMENT:     'Règlement pointé (autres contrats)',
  FAILED_EXTRA_CONTRACT_PAYMENT_REAUTH: 'Mot de passe refusé (règlement, autres contrats)',
  CANCEL_EXTRA_CONTRACT_ORDER:       'Contrat annulé (autres contrats)',
  FAILED_EXTRA_CONTRACT_ORDER_REAUTH: 'Mot de passe refusé (annulation, autres contrats)',
  REOPEN_EXTRA_CONTRACT_ORDER:       'Contrat renvoyé en correction (autres contrats)',
  FAILED_EXTRA_CONTRACT_REOPEN_REAUTH: 'Mot de passe refusé (correction, autres contrats)',
  CREATE_RECIPE:                     'Recette créée',
  UPDATE_RECIPE:                     'Recette modifiée',
  PUBLISH_RECIPE:                    'Recette publiée',
  UNPUBLISH_RECIPE:                  'Recette dépubliée',
};

export default function AdminJournalPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);

  useEffect(() => {
    if (!authLoading && (!user || user.role !== 'ADMIN')) {
      router.push('/admin/login');
    }
  }, [user, authLoading, router]);

  const loadLogs = useCallback(async () => {
    setLoadError(null);
    try {
      setLoading(true);
      const params = { page, limit: 50 };
      if (severityFilter !== 'ALL') params.severity = severityFilter;
      const data = await api.admin.auditLogs.getAll(params);
      setLogs(data.data.logs);
      setPagination(data.data.pagination);
    } catch (error) {
      logger.error('Erreur chargement journal:', error);
      setLoadError(error.message || 'Impossible de charger le journal.');
    } finally {
      setLoading(false);
    }
  }, [page, severityFilter]);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      loadLogs();
    }
  }, [user, loadLogs]);

  if (authLoading || loading) {
    return <div className="admin-loading">Chargement...</div>;
  }

  if (loadError) {
    return (
      <div className="admin-page">
        <div className="admin-error">
          <AlertCircle size={48} />
          <p>{loadError}</p>
          <button type="button" className="admin-btn-ghost" onClick={loadLogs}>
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">
            <ShieldCheck size={28} />
            Historique des actions
          </h1>
          <p className="admin-page-description">
            Toutes les actions critiques et importantes effectuées par les administrateurs
          </p>
        </div>
      </div>

      {/* Filtres */}
      <div className="journal-filters">
        {['ALL', 'CRITICAL', 'IMPORTANT'].map((s) => (
          <button
            key={s}
            className={severityFilter === s ? 'admin-btn-primary' : 'admin-btn-ghost'}
            onClick={() => { setSeverityFilter(s); setPage(1); }}
          >
            {s === 'ALL' ? 'Toutes' : s === 'CRITICAL' ? 'Critiques' : 'Importantes'}
          </button>
        ))}
      </div>

      {/* Tableau */}
      <div className="admin-table-container">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Niveau</th>
              <th scope="col">Action</th>
              <th scope="col">Cible</th>
              <th scope="col">Admin</th>
              <th scope="col">Détails</th>
              <th scope="col">IP</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="journal-empty">
                  Aucune entrée dans le journal
                </td>
              </tr>
            ) : (
              logs.map((log) => {
                const target = targetOf(log);
                return (
                  <tr key={log.id}>
                    <td className="journal-date">{numericDate(log.createdAt)} {time(log.createdAt)}</td>
                    <td>
                      {log.severity === 'CRITICAL' ? (
                        <span className="admin-badge admin-badge-red journal-severity-critical">
                          <ShieldAlert size={12} />
                          Critique
                        </span>
                      ) : (
                        <span className="admin-badge admin-badge-amber journal-severity-important">
                          <ShieldCheck size={12} />
                          Importante
                        </span>
                      )}
                    </td>
                    <td>{ACTION_LABELS[log.action] ?? log.action}</td>
                    <td className="journal-target">
                      {target
                        ? (
                          <>
                            <span className={target.isId ? 'journal-target-id' : 'journal-target-label'}>{target.text}</span>
                            {target.type && (
                              <span className="journal-target-type"> ({target.type})</span>
                            )}
                          </>
                        )
                        : '—'
                      }
                    </td>
                    <td className="journal-admin">{log.adminEmail}</td>
                    <td className="journal-details">{formatDetails(log.details)}</td>
                    <td className="journal-ip">{log.ipAddress ?? '—'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        page={pagination?.page ?? 1}
        totalPages={pagination?.totalPages}
        onPageChange={setPage}
      />
    </div>
  );
}
