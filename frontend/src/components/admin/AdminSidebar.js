'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import { Megaphone, Settings, ShoppingBasket, Tractor, Users, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useModal } from '../../contexts/ModalContext';
import api from '../../lib/api';
import { REQUESTS_CHANGED } from '../../lib/extraContractRequests';

// Mêmes familles et même ordre que les fiches de la page Aide.
const MENU_SECTIONS = [
  {
    id: 'accueil',
    items: [
      { title: 'Tableau de bord', path: '/admin', exact: true }
    ]
  },
  {
    id: 'semaine',
    title: 'Semaine de distribution',
    icon: ShoppingBasket,
    items: [
      { title: 'Panier hebdomadaire', path: '/admin/panier-hebdomadaire' },
      { title: 'Distribution', path: '/admin/distribution' },
      { title: 'Permanences', path: '/admin/permanences', badge: 'shifts' }
    ]
  },
  {
    id: 'adherents',
    title: 'Adhérents et contrats',
    icon: Users,
    items: [
      { title: 'Utilisateurs', path: '/admin/utilisateurs' },
      { title: 'Demandes abonnements', path: '/admin/demandes-abonnements', badge: 'subscriptions' },
      { title: 'Abonnements', path: '/admin/abonnements' },
      { title: 'Contrats', path: '/admin/contrats', badge: 'extraRequests' },
      { title: 'Trésorerie', path: '/admin/tresorerie' },
      { title: 'Tarifs', path: '/admin/tarifs' }
    ]
  },
  {
    id: 'fermes',
    title: 'Fermes et produits',
    icon: Tractor,
    items: [
      { title: 'Candidatures de fermes', path: '/admin/demandes-producteurs', badge: 'producers' },
      { title: 'Accès espace producteur', path: '/admin/acces-producteurs', badge: 'access' },
      { title: 'Producteurs', path: '/admin/producteurs' },
      { title: 'Produits', path: '/admin/produits' },
      { title: 'Recettes', path: '/admin/recettes' }
    ]
  },
  {
    id: 'messages',
    title: 'Parler aux adhérents',
    icon: Megaphone,
    items: [
      { title: 'Messages', path: '/admin/messages', badge: 'messages' },
      { title: 'Communication', path: '/admin/communication' },
      { title: 'Suivi des emails', path: '/admin/emails' },
      { title: 'Fermetures AMAP', path: '/admin/fermetures' }
    ]
  },
  {
    id: 'coulisses',
    title: 'En coulisse',
    icon: Settings,
    items: [
      { title: 'Journal d\'audit', path: '/admin/journal' },
      { title: 'Paramètres', path: '/admin/parametres' }
    ]
  },
  {
    id: 'aide',
    items: [
      { title: 'Aide', path: '/admin/aide' }
    ]
  }
];

export default function AdminSidebar({ currentPath, isOpen, onClose }) {
  const router = useRouter();
  const { logout } = useAuth();
  const { showConfirm } = useModal();
  const [counts, setCounts] = useState({ messages: 0, subscriptions: 0, producers: 0, access: 0, shifts: 0, extraRequests: 0 });

  useEffect(() => {
    const fetchUnreadCount = () => {
      api.contactMessages.getAll({ status: 'UNREAD' })
        .then(data => setCounts(prev => ({
          ...prev,
          messages: data.data.pagination?.total ?? data.data.messages?.length ?? 0
        })))
        .catch(() => {});
    };

    const fetchPendingCounts = () => {
      // Le total de la file, pas la longueur de sa première page.
      api.subscriptionRequests.getAll({ status: 'PENDING', limit: 1 })
        .then(data => setCounts(prev => ({ ...prev, subscriptions: data.data?.pagination?.total ?? 0 })))
        .catch(() => {});
      api.producerInquiries.getAll({ status: 'PENDING', limit: 1 })
        .then(data => setCounts(prev => ({ ...prev, producers: data.data?.pagination?.total ?? 0 })))
        .catch(() => {});
    };

    const fetchAccessCount = () => {
      api.producerAccessRequests.getAll({ status: 'PENDING', limit: 1 })
        .then(data => setCounts(prev => ({ ...prev, access: data.data?.pagination?.total ?? 0 })))
        .catch(() => {});
    };

    // Les demandes des autres contrats que personne n'a encore traitées.
    const fetchExtraRequestCount = () => {
      api.extraContracts.getAll({ status: 'PENDING' })
        .then(data => setCounts(prev => ({ ...prev, extraRequests: data.data?.requests?.length ?? 0 })))
        .catch(() => {});
    };

    const fetchProposalCount = () => {
      api.shifts.getPendingProposals()
        .then(data => setCounts(prev => ({ ...prev, shifts: data.data?.length ?? 0 })))
        .catch(() => {});
    };

    fetchUnreadCount();
    fetchPendingCounts();
    fetchAccessCount();
    fetchProposalCount();
    fetchExtraRequestCount();
    window.addEventListener('contact-unread-changed', fetchUnreadCount);
    window.addEventListener('producer-access-changed', fetchAccessCount);
    window.addEventListener('shift-proposals-changed', fetchProposalCount);
    window.addEventListener(REQUESTS_CHANGED, fetchExtraRequestCount);
    return () => {
      window.removeEventListener('contact-unread-changed', fetchUnreadCount);
      window.removeEventListener('producer-access-changed', fetchAccessCount);
      window.removeEventListener('shift-proposals-changed', fetchProposalCount);
      window.removeEventListener(REQUESTS_CHANGED, fetchExtraRequestCount);
    };
  }, []);

  const handleLogout = () => {
    showConfirm(
      'Déconnexion',
      'Êtes-vous sûr de vouloir vous déconnecter ?',
      () => {
        logout();
        router.push('/');
      }
    );
  };

  const isActive = (item) => (
    item.exact ? currentPath === item.path : currentPath.startsWith(item.path)
  );

  return (
    <aside
      id="admin-sidebar"
      className={`admin-sidebar ${isOpen ? 'admin-sidebar-open' : ''}`}
    >
      <div className="admin-sidebar-header">
        <Link href="/admin" className="admin-logo">
          <Image src="/icons/pea.png" alt="" width={30} height={30} />
          <span>
            <span className="admin-logo-text">Aux P&apos;tits Pois</span>
            <span className="admin-logo-kicker">Administration</span>
          </span>
        </Link>
        <button
          type="button"
          className="admin-sidebar-close"
          onClick={onClose}
          aria-label="Fermer le menu d'administration"
        >
          <X aria-hidden="true" size={20} strokeWidth={2} />
        </button>
      </div>

      <nav className="admin-sidebar-nav" aria-label="Navigation de l'administration">
        {MENU_SECTIONS.map(({ id, title, icon: Icon, items }) => (
          <div
            key={id}
            className="admin-nav-section"
            role={title ? 'group' : undefined}
            aria-labelledby={title ? `admin-nav-${id}` : undefined}
          >
            {title && (
              <p id={`admin-nav-${id}`} className="admin-nav-section-title">
                <Icon aria-hidden="true" size={15} strokeWidth={1.75} />
                <span>{title}</span>
              </p>
            )}
            {items.map((item) => {
              const count = item.badge ? counts[item.badge] : 0;

              return (
                <Link
                  key={item.path}
                  href={item.path}
                  className={`admin-nav-item ${isActive(item) ? 'admin-nav-item-active' : ''}`}
                  aria-current={isActive(item) ? 'page' : undefined}
                  onClick={onClose}
                >
                  <span>{item.title}</span>
                  {count > 0 && <span className="admin-nav-count">{count}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="admin-sidebar-footer">
        <Link href="/">
          <span className="admin-sidebar-back-arrow" aria-hidden="true">←</span>
          <span>Retour au site</span>
        </Link>
        <button type="button" onClick={handleLogout}>Déconnexion</button>
      </div>
    </aside>
  );
}
