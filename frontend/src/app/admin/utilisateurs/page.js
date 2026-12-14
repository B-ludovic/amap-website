'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import api from '../../../lib/api';
import { useModal } from '../../../contexts/ModalContext';
import { useAuth } from '../../../contexts/AuthContext';
import AdminModal from '../../../components/admin/AdminModal';
import AdminPagination from '../../../components/admin/AdminPagination';
import { monthYear, longDate, phone, plural } from '../../../lib/format';
import '../../../styles/admin/users.css';

// Les rôles de l'enum UserRole.
const ROLES = [
  { value: 'MEMBER', label: 'Adhérent', tone: '' },
  { value: 'VOLUNTEER', label: 'Bénévole', tone: 'admin-badge-green' },
  { value: 'PRODUCER', label: 'Producteur', tone: 'admin-badge-ink' },
  { value: 'ADMIN', label: 'Administrateur', shortLabel: 'Admin', tone: 'admin-badge-brown' }
];

// PRODUCER ne s'attribue pas ici : il naît de l'approbation d'une demande d'accès.
const ASSIGNABLE_ROLES = ROLES.filter(role => role.value !== 'PRODUCER');

const PAGE_SIZE = 20;

function roleOf(value) {
  return ROLES.find(role => role.value === value);
}

export default function AdminUsersPage() {
  const { showConfirm, showSuccess, showError } = useModal();
  const { user: moi } = useAuth();

  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [draftRole, setDraftRole] = useState('MEMBER');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const debounceRef = useRef(null);

  const fetchUsers = useCallback(async ({ search: term, role: roleFilter, page: wanted }) => {
    setLoading(true);
    try {
      const response = await api.admin.users.getAll({
        page: wanted,
        limit: PAGE_SIZE,
        ...(roleFilter && { role: roleFilter }),
        ...(term && { search: term })
      });
      setUsers(response.data.users);
      setPagination(response.data.pagination);
    } catch (error) {
      showError('Erreur', 'Impossible de charger les utilisateurs.');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  /* La recherche part vers le serveur après une pause de frappe : la liste est
     paginée, filtrer les seuls résultats déjà chargés donnerait un compte faux. */
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      fetchUsers({ search, role, page });
    }, search ? 300 : 0);

    return () => clearTimeout(debounceRef.current);
  }, [search, role, page, fetchUsers]);

  const openUser = (user) => {
    setSelected(user);
    setDraftRole(user.role);
    setPassword('');
  };

  const closeUser = () => {
    setSelected(null);
    setPassword('');
  };

  const handleSaveRole = async () => {
    if (!selected || draftRole === selected.role) {
      closeUser();
      return;
    }

    setSaving(true);
    try {
      await api.admin.users.changeRole(selected.id, draftRole, password);
      showSuccess('Rôle modifié', `${selected.firstName} ${selected.lastName} est désormais ${roleOf(draftRole)?.label.toLowerCase()}.`);
      closeUser();
      fetchUsers({ search, role, page });
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    try {
      await api.auth.resendConfirmation(selected.email);
      showSuccess('Email envoyé', `Un nouvel email de vérification est parti vers ${selected.email}.`);
    } catch (error) {
      showError('Erreur', error.message);
    }
  };

  const handleDelete = () => {
    const user = selected;
    const motDePasse = password;
    const accesProducteur = user.role === 'PRODUCER' ? ' Son accès producteur est retiré avec le compte.' : '';
    showConfirm(
      'Supprimer le compte',
      `Supprimer ${user.firstName} ${user.lastName} ? Cette action est irréversible.${accesProducteur}`,
      async () => {
        try {
          const response = await api.admin.users.delete(user.id, motDePasse);
          const liberees = response.releasedShifts ?? 0;
          showSuccess('Compte supprimé', liberees > 0
            ? `${user.firstName} ${user.lastName} a été supprimé. ${liberees} ${plural(liberees, 'permanence à venir est libérée', 'permanences à venir sont libérées')} : les autres admins sont prévenus.`
            : `${user.firstName} ${user.lastName} a été supprimé.`);
          closeUser();
          fetchUsers({ search, role, page });
        } catch (error) {
          showError('Erreur', error.message);
        }
      }
    );
  };

  const handleResetTotp = () => {
    const user = selected;
    const motDePasse = password;
    showConfirm(
      'Retirer la double authentification',
      `Retirer la double authentification de ${user.firstName} ${user.lastName} ? Ses sessions ouvertes sont fermées, son mot de passe suffira à se reconnecter. Un courriel le prévient en vous nommant.`,
      async () => {
        try {
          await api.admin.users.resetTotp(user.id, motDePasse);
          showSuccess('Double authentification retirée', `${user.firstName} ${user.lastName} se reconnecte avec son mot de passe et peut la réactiver depuis « Mon compte ».`);
          closeUser();
          fetchUsers({ search, role, page });
        } catch (error) {
          showError('Erreur', error.message);
        }
      }
    );
  };

  const isProducer = selected?.role === 'PRODUCER';
  const totpRetirable = Boolean(selected?.totpEnabledAt) && selected?.id !== moi?.id;

  const changeFilter = (setter) => (event) => {
    setter(event.target.value);
    setPage(1);
  };

  return (
    <div className="admin-users">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Utilisateurs</h1>
          <p className="admin-title-lead">
            {pagination.total} {plural(pagination.total, 'compte', 'comptes')} — adhérents, bénévoles et administrateurs.
          </p>
        </div>
      </div>

      <div className="admin-toolbar-da">
        <label htmlFor="admin-users-search" className="sr-only">Rechercher un utilisateur</label>
        <input
          id="admin-users-search"
          type="text"
          className="admin-search-field"
          placeholder="Rechercher un utilisateur…"
          value={search}
          onChange={changeFilter(setSearch)}
        />

        <label htmlFor="admin-users-role" className="sr-only">Filtrer par rôle</label>
        <select
          id="admin-users-role"
          className="admin-select"
          value={role}
          onChange={changeFilter(setRole)}
        >
          <option value="">Tous les rôles</option>
          {ROLES.map(item => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>

        <span className="admin-toolbar-count">
          {pagination.total} {plural(pagination.total, 'compte', 'comptes')}
        </span>
      </div>

      <div className="admin-panel admin-users-table">
        <div className="admin-table-head">
          <span>Nom</span>
          <span>Email</span>
          <span className="admin-users-phone">Téléphone</span>
          <span>Rôle</span>
          <span>Abos</span>
          <span className="admin-users-since">Inscription</span>
          <span className="admin-cell-right">Action</span>
        </div>

        {loading ? (
          <p className="admin-empty">Chargement…</p>
        ) : users.length === 0 ? (
          <p className="admin-empty">Aucun utilisateur ne correspond à cette recherche.</p>
        ) : (
          users.map((user) => {
            const userRole = roleOf(user.role);

            return (
              <div key={user.id} className="admin-table-row">
                <span className="admin-cell-strong">{user.firstName} {user.lastName}</span>
                <span className="admin-cell-mono admin-users-email">{user.email}</span>
                <span className="admin-cell-mono admin-users-phone">{phone(user.phone)}</span>
                <span>
                  <span className={`admin-badge ${userRole?.tone ?? ''}`}>
                    {userRole?.shortLabel ?? userRole?.label ?? user.role}
                  </span>
                </span>
                <span className="admin-users-count">{user._count?.subscriptions ?? 0}</span>
                <span className="admin-cell-mono admin-users-since">{monthYear(user.createdAt)}</span>
                <span className="admin-cell-right">
                  <button type="button" className="admin-btn-link" onClick={() => openUser(user)}>
                    Ouvrir
                  </button>
                </span>
              </div>
            );
          })
        )}

        <AdminPagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
        />
      </div>

      {selected && (
        <AdminModal title="Fiche utilisateur" width="560px" onClose={closeUser}>
          <dl className="def-list admin-def">
            <div className="def-row">
              <dt className="def-label">Nom complet</dt>
              <dd className="def-value">{selected.firstName} {selected.lastName}</dd>
            </div>
            <div className="def-row">
              <dt className="def-label">Email</dt>
              <dd className="def-value def-value-mono">{selected.email}</dd>
            </div>
            <div className="def-row">
              <dt className="def-label">Téléphone</dt>
              <dd className="def-value def-value-mono">{phone(selected.phone)}</dd>
            </div>
            <div className="def-row">
              <dt className="def-label">Inscription</dt>
              <dd className="def-value def-value-mono">{longDate(selected.createdAt)}</dd>
            </div>
            <div className="def-row">
              <dt className="def-label">Email vérifié</dt>
              <dd className="def-value def-value-mono">{selected.emailVerified ? 'Oui' : 'Non'}</dd>
            </div>
            <div className="def-row">
              <dt className="def-label">Abonnements</dt>
              <dd className="def-value def-value-mono">{selected._count?.subscriptions ?? 0}</dd>
            </div>
            {(selected.role === 'ADMIN' || selected.totpEnabledAt) && (
              <div className="def-row">
                <dt className="def-label">Double authentification</dt>
                <dd className="def-value def-value-mono">
                  {selected.totpEnabledAt ? `Active depuis le ${longDate(selected.totpEnabledAt)}` : 'Non'}
                </dd>
              </div>
            )}
          </dl>

          {isProducer ? (
            <div style={{ marginBottom: '26px' }}>
              <span className="admin-field-label">Rôle</span>
              <p className="admin-fact-value">Producteur · {selected.producer?.name ?? 'fiche introuvable'}</p>
              <p className="admin-user-password-hint">
                Ce rôle se retire avec l&apos;accès, depuis les accès accordés de l&apos;écran{' '}
                <Link href="/admin/acces-producteurs?statut=APPROVED">Accès espace producteur</Link>.
              </p>
            </div>
          ) : (
            <div style={{ marginBottom: '26px' }}>
              <label htmlFor="admin-user-role" className="admin-field-label">Rôle</label>
              <select
                id="admin-user-role"
                className="admin-select-full"
                value={draftRole}
                onChange={(event) => setDraftRole(event.target.value)}
              >
                {ASSIGNABLE_ROLES.map(item => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
          )}

          <div className="admin-user-password">
            <label htmlFor="admin-user-password" className="admin-field-label">Votre mot de passe</label>
            <input
              id="admin-user-password"
              type="password"
              className="admin-input"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-describedby="admin-user-password-hint"
            />
            <p id="admin-user-password-hint" className="admin-user-password-hint">
              Demandé pour changer le rôle{totpRetirable && ', retirer la double authentification'} ou
              supprimer le compte. Le journal garde la trace des refus.
            </p>
          </div>

          <div className="admin-modal-actions">
            {!isProducer && (
              <button
                type="button"
                className="admin-btn-primary"
                onClick={handleSaveRole}
                disabled={saving || (draftRole !== selected.role && !password)}
              >
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            )}
            {!selected.emailVerified && (
              <button type="button" className="admin-btn-ghost" onClick={handleResendVerification}>
                Renvoyer l&apos;email de vérification
              </button>
            )}
            {totpRetirable && (
              <button type="button" className="admin-btn-ghost" onClick={handleResetTotp} disabled={!password}>
                Retirer la double authentification
              </button>
            )}
            <span className="admin-modal-actions-end">
              <button type="button" className="admin-btn-danger" onClick={handleDelete} disabled={!password}>
                Supprimer le compte
              </button>
            </span>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
