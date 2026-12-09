'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useAuth } from '../../contexts/AuthContext';
import { useModal } from '../../contexts/ModalContext';
import api, { auth as authApi } from '../../lib/api';
import { dayMonthYearLong, parisMonthYear } from '../../lib/format';
import { isTransfer } from '../../lib/payments';
import { CONTACT_EMAIL } from '../../constants/association';
import PermanencesCard from '../../components/account/PermanencesCard';
import ExtraContractsCard from '../../components/account/ExtraContractsCard';
import '../../styles/public/compte.css';

/* Formatage maison plutôt qu'Intl : le rendu doit être identique côté serveur
   et côté navigateur, sans quoi React signale une divergence d'hydratation. */
const DAYS_SHORT = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const DAYS_LONG = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;
const PAUSE_WEEKS_ALLOWED = 2; // le backend plafonne les pauses à 14 jours

const STATUS = {
  ACTIVE: { label: 'Actif', tone: '' },
  PAUSED: { label: 'En pause', tone: ' is-soon' },
  PENDING: { label: 'En attente', tone: ' is-soon' },
  EXPIRED: { label: 'Expiré', tone: ' is-off' },
  CANCELLED: { label: 'Résilié', tone: ' is-off' },
};

const TYPE_LABEL = { ANNUAL: 'Annuel', DISCOVERY: 'Découverte' };
const SIZE_LABEL = { SMALL: 'petit panier', LARGE: 'grand panier' };
const SIZE_WEIGHT = { SMALL: '2 à 4 kg', LARGE: '6 à 8 kg' };
const ROLE_LABEL = { MEMBER: 'Adhérent', VOLUNTEER: 'Bénévole', ADMIN: 'Administrateur', PRODUCER: 'Producteur' };

/* Le sort de chaque échéance, dit du point de vue de l'adhérent : le mois où la
   ferme encaisse le chèque, celui noté au dos, ou le mois du virement. */
const CHEQUE_PHRASE = {
  RECEIVED: (cheque) => `encaissement par la ferme en ${parisMonthYear(cheque.dueDate)}`,
  REMITTED: (cheque) => `remis à la ferme, encaissement en ${parisMonthYear(cheque.dueDate)}`,
  FAILED: () => 'rejeté par la banque — contactez-nous',
  RETURNED: () => 'rendu'
};

const TRANSFER_PHRASE = {
  EXPECTED: (virement) => `virement attendu en ${parisMonthYear(virement.dueDate)}`,
  RECEIVED: (virement) => `virement de ${parisMonthYear(virement.dueDate)}, reçu par la ferme`,
  FAILED: () => 'virement manquant — contactez-nous',
  RETURNED: () => 'annulé'
};

const paymentPhrase = (payment) => (
  (isTransfer(payment) ? TRANSFER_PHRASE : CHEQUE_PHRASE)[payment.status] ?? (() => payment.status)
)(payment);

/* « 4 chèques » ou « 4 virements », et ce que dit la ligne sous le nombre. */
function reglementResume(lignes) {
  const parVirement = lignes.some(isTransfer);
  const prochaine = nextCheque(lignes);
  return {
    parVirement,
    nombre: `${lignes.length} ${plural(lignes.length, parVirement ? 'virement' : 'chèque', parVirement ? 'virements' : 'chèques')}`,
    suite: prochaine
      ? `prochain ${parVirement ? 'virement' : 'encaissement'} en ${parisMonthYear(prochaine.dueDate)}`
      : parVirement ? 'aucun virement à venir' : 'tous encaissés'
  };
}

/* La maquette pose une quantité à droite de chaque ligne du panier ; le modèle
   de données n'en porte pas (WeeklyBasketItem n'a que le produit). La catégorie
   tient le même rôle : une mention courte, toujours sur une ligne. */
const CATEGORY_LABEL = {
  VEGETABLES: 'Légumes',
  FRUITS: 'Fruits',
  EGGS: 'Œufs',
  GROCERY: 'Épicerie',
};

function toDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/* « mer. 19 août » */
function dayMonth(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${DAYS_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/* « 2 sept. 2025 » */
function dayMonthYear(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/* « Mercredi 2 septembre » */
function longDate(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${DAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/* « 12 juillet » */
function dayAndMonth(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/* « 18:15 » → « 18h15 » */
function hourLabel(value) {
  return (value || '').replace(':', 'h');
}

/* Le créneau est saisi en texte libre côté admin (« Mercredi 18h15 - 19h15 »,
   « Chaque mercredi entre 18h15 et 19h15 ») : on n'en garde que les deux heures,
   rendues comme dans la maquette — « 18h15 → 19h15 ». */
function scheduleRange(schedule) {
  if (!schedule) return '';
  const match = schedule.match(/(\d{1,2}\s?h\s?\d{0,2})\s*(?:-|–|—|à|et|→)\s*(\d{1,2}\s?h\s?\d{0,2})/i);
  if (!match) return schedule;
  return `${match[1].replace(/\s/g, '')} → ${match[2].replace(/\s/g, '')}`;
}

function euro(value) {
  const [whole, cents] = Number(value || 0).toFixed(2).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${cents} €`;
}

function plural(count, singular, pluralForm) {
  return count > 1 ? pluralForm : singular;
}

function nextConfirmedShift(myShifts) {
  const now = Date.now();
  return (myShifts ?? [])
    .filter((volunteer) => volunteer.status === 'CONFIRMED' && toDate(volunteer.shift?.distributionDate) >= now)
    .sort((a, b) => new Date(a.shift.distributionDate) - new Date(b.shift.distributionDate))[0] ?? null;
}

/* La prochaine échéance : chèque en main ou remis, virement attendu, mois à venir. */
function nextCheque(cheques) {
  const now = Date.now();
  return cheques.find((cheque) => ['RECEIVED', 'REMITTED', 'EXPECTED'].includes(cheque.status)
    && toDate(cheque.dueDate) >= now) ?? null;
}

export default function ComptePage() {
  const router = useRouter();
  const { user, loading, isAuthenticated, logout, updateUser } = useAuth();
  const { showError } = useModal();

  const [subscription, setSubscription] = useState(null);
  const [upcoming, setUpcoming] = useState(null);
  const [basket, setBasket] = useState(null);
  const [nextShift, setNextShift] = useState(null);
  // null : la liste n'a pas pu être lue.
  const [extraContracts, setExtraContracts] = useState(null);
  const [dataLoading, setDataLoading] = useState(true);
  // Instant relevé au chargement : le rendu ne lit pas l'horloge, il doit rester pur.
  const [loadedAt, setLoadedAt] = useState(null);

  const [resendStatus, setResendStatus] = useState('idle'); // idle | sending | sent
  const [exportStatus, setExportStatus] = useState('idle'); // idle | working | ready
  const [contractStatus, setContractStatus] = useState('idle'); // idle | working
  const [deleteStep, setDeleteStep] = useState('idle'); // idle | armed | working
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState('idle'); // idle | working

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.push('/auth/login');
    }
  }, [isAuthenticated, loading, router]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let cancelled = false;

    async function loadDashboard() {
      // Quatre sources indépendantes : l'échec de l'une ne doit pas vider les autres
      const [subRes, basketRes, shiftsRes, extraRes] = await Promise.allSettled([
        api.subscriptions.getMySubscription(),
        api.weeklyBaskets.getCurrent(),
        api.shifts.getMyShifts(),
        api.extraContracts.getMine(),
      ]);

      if (cancelled) return;

      setLoadedAt(Date.now());
      if (subRes.status === 'fulfilled') {
        setSubscription(subRes.value?.data?.current ?? null);
        setUpcoming(subRes.value?.data?.upcoming ?? null);
      }
      if (basketRes.status === 'fulfilled') setBasket(basketRes.value?.data ?? null);

      if (shiftsRes.status === 'fulfilled') {
        setNextShift(nextConfirmedShift(shiftsRes.value?.data));
      }
      if (extraRes.status === 'fulfilled') setExtraContracts(extraRes.value?.data ?? null);

      setDataLoading(false);
    }

    loadDashboard();
    return () => { cancelled = true; };
  }, [isAuthenticated]);

  const handleResendConfirmation = useCallback(async () => {
    setResendStatus('sending');
    try {
      await authApi.resendConfirmation(user.email);
      setResendStatus('sent');
    } catch {
      setResendStatus('idle');
    }
  }, [user]);

  const handleExportData = useCallback(async () => {
    setExportStatus('working');
    try {
      const data = await authApi.exportMe();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'mes-donnees-auxptitspois.json';
      link.click();
      URL.revokeObjectURL(url);
      setExportStatus('ready');
    } catch {
      setExportStatus('idle');
    }
  }, []);

  const handleContract = useCallback(async (contract) => {
    if (!contract) return;
    setContractStatus('working');
    try {
      const url = await api.subscriptions.getContractBlobUrl(contract.id);
      const link = document.createElement('a');
      link.href = url;
      link.download = `contrat-${contract.subscriptionNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      showError('Contrat indisponible', "Le contrat n'a pas pu être généré. Réessayez plus tard ou écrivez au collectif.");
    } finally {
      setContractStatus('idle');
    }
  }, [showError]);

  /* Le même réglage que la page /desabonnement, atteint par l'autre porte : ici
     la session dit qui parle, là-bas c'est le sceau du lien reçu par email. La
     valeur affichée reste celle du contexte d'authentification, mise à jour
     après la réponse du serveur — l'écran ne bascule qu'une fois le changement
     réellement enregistré. */
  const handleNewsletterToggle = useCallback(async () => {
    const next = !user.newsletterOptIn;
    setNewsletterStatus('working');
    try {
      await api.newsletterPreferences.setMine(next);
      updateUser({ ...user, newsletterOptIn: next });
    } catch {
      showError(
        'Réglage non enregistré',
        "Votre préférence d'emails n'a pas pu être enregistrée. Réessayez dans un instant."
      );
    } finally {
      setNewsletterStatus('idle');
    }
  }, [user, updateUser, showError]);

  const handleDeleteAccount = useCallback(async () => {
    setDeleteStep('working');
    setDeleteError('');
    try {
      await authApi.deleteMe(deletePassword);
      await logout();
      router.push('/');
    } catch (error) {
      setDeleteError(error.message);
      setDeleteStep('armed');
    }
  }, [deletePassword, logout, router]);

  const refreshNextShift = useCallback(async () => {
    try {
      const response = await api.shifts.getMyShifts();
      setNextShift(nextConfirmedShift(response?.data));
    } catch {
      // La ligne garde sa dernière valeur ; la carte des permanences reste juste.
    }
  }, []);

  const reloadExtraContracts = useCallback(async () => {
    try {
      const response = await api.extraContracts.getMine();
      setExtraContracts(response?.data ?? null);
    } catch {
      // La carte garde la dernière liste lue ; le message du geste reste affiché.
    }
  }, []);

  const cancelDeleteAccount = () => {
    setDeleteStep('idle');
    setDeletePassword('');
    setDeleteError('');
  };

  if (loading || !user) {
    return (
      <div className="account-page">
        <section className="container account-head">
          <p className="account-loading">Chargement…</p>
        </section>
      </div>
    );
  }

  /* ---------- Dérivés de l'abonnement ---------- */
  const status = STATUS[subscription?.status]
    ?? (upcoming ? { label: 'À venir', tone: ' is-soon' } : { label: 'Aucun', tone: ' is-off' });
  const start = toDate(subscription?.startDate);
  const end = toDate(subscription?.endDate);
  const totalWeeks = start && end ? Math.max(1, Math.round((end - start) / WEEK_MS)) : null;
  const currentWeek = start && totalWeeks && loadedAt
    ? Math.min(Math.max(Math.ceil((loadedAt - start) / WEEK_MS), 1), totalWeeks)
    : null;
  const progress = totalWeeks ? Math.round((currentWeek / totalWeeks) * 100) : 0;

  // Les échéances arrivent déjà triées par mois d'encaissement.
  const cheques = subscription?.payments ?? [];
  const reglement = reglementResume(cheques);

  const pauses = subscription?.pauses ?? [];
  const pauseDaysUsed = pauses.reduce(
    (sum, pause) => sum + Math.round((new Date(pause.endDate) - new Date(pause.startDate)) / DAY_MS),
    0
  );
  const pauseWeeksUsed = Math.ceil(pauseDaysUsed / 7);
  const pausesLeft = Math.max(0, PAUSE_WEEKS_ALLOWED - pauseWeeksUsed);

  const upcomingCheques = upcoming?.payments ?? [];
  const upcomingReglement = reglementResume(upcomingCheques);

  const pickup = subscription?.pickupLocation;
  const nextPickupDate = basket?.distributionDate ?? null;

  const items = basket?.items ?? [];
  const lastRow = Math.floor(Math.max(items.length - 1, 0) / 2);

  const needsVerification = !user.emailVerified && resendStatus !== 'sent';

  return (
    <div className="account-page">

      {/* En-tête et chiffres de la saison */}
      <section className="container account-head">
        <div className="eyebrow">Espace adhérent · {user.firstName} {user.lastName}</div>
        <h1 className="account-title">Mon compte.</h1>

        <div className="account-stats">
          <div className="account-stat">
            <div className="account-label">Abonnement</div>
            <div className={`account-badge${status.tone}`}>
              <span className="account-badge-dot" aria-hidden="true" />
              <span className="account-badge-text">{status.label}</span>
            </div>
          </div>
          <div className="account-stat">
            <div className="account-label">Prochain retrait</div>
            <div className="account-stat-value">{nextPickupDate ? dayMonth(nextPickupDate) : '—'}</div>
          </div>
          <div className="account-stat">
            <div className="account-label">Semaine</div>
            <div className="account-stat-value">{totalWeeks ? `${currentWeek} / ${totalWeeks}` : '—'}</div>
          </div>
          <div className="account-stat">
            <div className="account-label">Pauses restantes</div>
            <div className={`account-stat-value${subscription && pausesLeft === 0 ? ' is-spent' : ''}`}>
              {subscription ? `${pausesLeft} / ${PAUSE_WEEKS_ALLOWED}` : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Vérification de l'adresse email */}
      {needsVerification && (
        <section className="container account-notice-band">
          <div className="account-notice">
            <span className="account-label">Email non vérifié</span>
            <p className="account-notice-text">
              Confirmez votre adresse pour recevoir la composition du panier et les alertes de distribution.
            </p>
            <button
              type="button"
              className="account-notice-btn"
              onClick={handleResendConfirmation}
              disabled={resendStatus === 'sending'}
            >
              {resendStatus === 'sending' ? 'Envoi…' : "Renvoyer l'email"}
            </button>
          </div>
        </section>
      )}

      {resendStatus === 'sent' && (
        <section className="container account-notice-band">
          <div className="account-notice-ok">
            <span className="account-notice-ok-dot" aria-hidden="true" />
            <span className="account-notice-ok-text">
              Email envoyé — cliquez sur le lien reçu pour finir la vérification.
            </span>
          </div>
        </section>
      )}

      <section className="container account-main">

        <div className="account-col">

          {/* Panier de la semaine */}
          {dataLoading && <p className="account-loading">Chargement de votre espace…</p>}

          {!dataLoading && basket && (
            <article className="account-card">
              <div className="account-card-head">
                <h2 className="account-card-title">Le panier de cette semaine</h2>
                <div className="account-live">
                  <span className="live-dot" aria-hidden="true" />
                  <span className="account-live-text">Publié · semaine {basket.weekNumber}</span>
                </div>
              </div>
              <div className="account-basket-body">
                <div>
                  <div className="account-items">
                    {items.map((item, index) => (
                      <div
                        key={item.id}
                        className={`account-item${Math.floor(index / 2) === lastRow ? ' is-last-row' : ''}`}
                      >
                        <span className="account-item-name">
                          {item.product?.name ?? item.customProductName}
                        </span>
                        <span className="account-item-meta">
                          {CATEGORY_LABEL[item.product?.category] ?? 'Panier'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {basket.notes && <p className="account-basket-note">{basket.notes}</p>}
                </div>

                <div className="account-pickup">
                  <Image
                    src="/placeholder/legumes-ete.webp"
                    alt="Légumes de saison du panier"
                    width={232}
                    height={232}
                    className="account-pickup-img"
                  />
                  <div className="account-pickup-body">
                    <div className="account-label">Retrait</div>
                    <div className="account-pickup-when">
                      {dayMonth(basket.distributionDate)}
                      {pickup?.schedule && (
                        <>
                          <br />
                          {scheduleRange(pickup.schedule)}
                        </>
                      )}
                    </div>
                    {pickup && (
                      <div className="account-pickup-where">{pickup.name}, {pickup.city}</div>
                    )}
                  </div>
                </div>
              </div>
            </article>
          )}

          {/* Abonnement en cours */}
          {!dataLoading && subscription && (
            <article className="account-card">
              <div className="account-card-head">
                <h2 className="account-card-title">Mon abonnement</h2>
                <span className="account-card-note">
                  Contrat {start?.getFullYear()}
                  {end && end.getFullYear() !== start?.getFullYear() ? ` — ${end.getFullYear()}` : ''}
                </span>
              </div>
              <div className="account-sub-body">

                <div className="account-sub-stats">
                  <div className="account-sub-stat">
                    <div className="account-label">Formule</div>
                    <div className="account-sub-formula">
                      {TYPE_LABEL[subscription.type]} · {SIZE_LABEL[subscription.basketSize]}
                    </div>
                    <div className="account-sub-hint">
                      {SIZE_WEIGHT[subscription.basketSize]} · {totalWeeks} semaines
                      {subscription.pricingType === 'SOLIDARITY' ? ' · tarif solidaire' : ''}
                    </div>
                  </div>
                  <div className="account-sub-stat">
                    <div className="account-label">Montant</div>
                    <div className="account-sub-amount">{euro(subscription.price)}</div>
                    <div className="account-sub-hint">
                      {totalWeeks ? `soit ${euro(subscription.price / totalWeeks)} la semaine` : 'sur la saison'}
                    </div>
                  </div>
                  {/* Nombre d'échéances et mois de la prochaine. */}
                  <div className="account-sub-stat">
                    <div className="account-label">Règlement</div>
                    <div className="account-sub-amount">
                      {cheques.length > 0 ? reglement.nombre : euro(subscription.paidAmount)}
                    </div>
                    <div className="account-sub-hint">
                      {cheques.length === 0 ? 'à remettre lors d’une permanence' : reglement.suite}
                    </div>
                  </div>
                </div>

                {cheques.length > 0 && (
                  <div className="account-cheques">
                    <div className="account-label">{reglement.parVirement ? 'Vos virements' : 'Vos chèques'}</div>
                    <ul className="account-cheques-list">
                      {cheques.map((cheque) => (
                        <li key={cheque.id} className="account-cheques-item">
                          <span className="account-cheques-amount">{euro(cheque.amount)}</span>
                          <span className="account-cheques-state">
                            {paymentPhrase(cheque)}
                          </span>
                          {cheque.checkNumber && (
                            <span className="account-cheques-number">n° {cheque.checkNumber}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {reglement.parVirement && (
                      <p className="account-cheques-note">
                        Libellé à indiquer sur chaque virement : <strong>{subscription.subscriptionNumber}</strong>.
                      </p>
                    )}
                    <p className="account-cheques-note">
                      Une suspension de panier ne modifie pas ces montants : l’engagement
                      couvre la saison entière, c’est ce qui permet au producteur de semer
                      à l’avance.
                    </p>
                  </div>
                )}

                <div className="account-progress">
                  <div className="account-progress-head">
                    <span className="account-label">Avancement de la saison</span>
                    <span className="account-progress-count">
                      {currentWeek} sur {totalWeeks} distributions
                    </span>
                  </div>
                  <div
                    className="account-progress-track"
                    role="progressbar"
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Avancement de la saison"
                  >
                    <div className="account-progress-fill" style={{ width: `${progress}%` }} />
                  </div>
                  <div className="account-progress-foot">
                    <span className="account-progress-date">{dayMonthYear(subscription.startDate)}</span>
                    <span className="account-progress-date">{dayMonthYear(subscription.endDate)}</span>
                  </div>
                </div>

                <div className="account-rows">
                  <div className="account-row">
                    <span className="account-label">Semaines de pause</span>
                    <span className="account-row-value">
                      {pauses.length === 0
                        ? `Aucune pause posée cette saison — vous disposez de ${PAUSE_WEEKS_ALLOWED} semaines.`
                        : `${pauses.map((pause) => `du ${dayAndMonth(pause.startDate)} au ${dayAndMonth(pause.endDate)}`).join(', ')} — ${
                          pausesLeft > 0
                            ? `il vous reste ${pausesLeft} ${plural(pausesLeft, 'semaine', 'semaines')} de pause.`
                            : 'vous avez utilisé vos deux semaines de pause pour cette saison.'
                        }`}
                    </span>
                  </div>
                  <div className="account-row">
                    <span className="account-label">Prochaine permanence</span>
                    <span className="account-row-value">
                      {nextShift
                        ? `${longDate(nextShift.shift.distributionDate)}, ${hourLabel(nextShift.shift.startTime)} → ${hourLabel(nextShift.shift.endTime)}`
                        : 'Aucune permanence inscrite pour le moment.'}
                    </span>
                  </div>
                </div>

                <div className="account-actions">
                  <Link href="/contact" className="btn btn-secondary account-btn">
                    {pausesLeft > 0 ? 'Demander une semaine de pause' : 'Aucune pause disponible'}
                  </Link>
                  <button
                    type="button"
                    className="btn btn-secondary account-btn"
                    onClick={() => handleContract(subscription)}
                    disabled={contractStatus === 'working'}
                  >
                    {contractStatus === 'working' ? 'Préparation du PDF…' : 'Télécharger mon contrat'}
                  </button>
                </div>
              </div>
            </article>
          )}

          {!dataLoading && subscription && (
            <PermanencesCard
              userId={user.id}
              contractStart={subscription.startDate}
              contractEnd={subscription.endDate}
              onChange={refreshNextShift}
            />
          )}

          {/* Contrat déjà signé qui n'a pas commencé : un renouvellement, ou un premier contrat */}
          {!dataLoading && upcoming && (
            <article className="account-card">
              <div className="account-card-head">
                <h2 className="account-card-title">{subscription ? 'Mon prochain contrat' : 'Mon abonnement'}</h2>
                <span className="account-card-note">Commence le {dayMonthYearLong(upcoming.startDate)}</span>
              </div>
              <div className="account-sub-body">
                <div className="account-sub-stats">
                  <div className="account-sub-stat">
                    <div className="account-label">Formule</div>
                    <div className="account-sub-formula">
                      {TYPE_LABEL[upcoming.type]} · {SIZE_LABEL[upcoming.basketSize]}
                    </div>
                    <div className="account-sub-hint">
                      du {dayMonthYearLong(upcoming.startDate)} au {dayMonthYearLong(upcoming.endDate)}
                      {' · '}{upcoming.deliveredWeeks} distributions
                      {upcoming.pricingType === 'SOLIDARITY' ? ' · tarif solidaire' : ''}
                    </div>
                  </div>
                  <div className="account-sub-stat">
                    <div className="account-label">Montant</div>
                    <div className="account-sub-amount">{euro(upcoming.price)}</div>
                    <div className="account-sub-hint">soit {euro(upcoming.price / upcoming.deliveredWeeks)} par panier</div>
                  </div>
                  <div className="account-sub-stat">
                    <div className="account-label">Règlement</div>
                    <div className="account-sub-amount">
                      {upcomingCheques.length > 0 ? upcomingReglement.nombre : 'En attente'}
                    </div>
                    <div className="account-sub-hint">
                      {upcomingCheques.length === 0 ? 'à remettre lors d’une permanence' : upcomingReglement.suite}
                    </div>
                  </div>
                </div>

                <div className="account-actions">
                  <button
                    type="button"
                    className="btn btn-secondary account-btn"
                    onClick={() => handleContract(upcoming)}
                    disabled={contractStatus === 'working'}
                  >
                    {contractStatus === 'working' ? 'Préparation du PDF…' : 'Télécharger ce contrat'}
                  </button>
                </div>
              </div>
            </article>
          )}

          {/* Aucun abonnement en cours */}
          {!dataLoading && !subscription && !upcoming && (
            <article className="account-card">
              <div className="account-card-head">
                <h2 className="account-card-title">Mon abonnement</h2>
                <span className="account-card-note">Aucun contrat en cours</span>
              </div>
              <div className="account-empty">
                <p className="account-empty-text">
                  Vous n&apos;avez pas d&apos;abonnement actif. Les formules se réservent à
                  l&apos;année ou sur trois mois, et une demande passe par le collectif avant
                  d&apos;être validée.
                </p>
                <Link href="/nos-abonnements" className="btn btn-primary account-btn">
                  Voir les formules
                </Link>
              </div>
            </article>
          )}

          {!dataLoading && (
            <ExtraContractsCard contracts={extraContracts} onChange={reloadExtraContracts} />
          )}
        </div>

        <div className="account-aside">

          {/* Coordonnées */}
          <article className="account-card">
            <div className="account-card-head">
              <h2 className="account-card-title">Mes informations</h2>
            </div>
            <div className="account-info-body">
              <div className="account-info-row">
                <div className="account-label">Nom complet</div>
                <div className="account-info-value">{user.firstName} {user.lastName}</div>
              </div>
              <div className="account-info-row">
                <div className="account-label">Email</div>
                <div className="account-info-value is-mono">{user.email}</div>
              </div>
              {user.phone && (
                <div className="account-info-row">
                  <div className="account-label">Téléphone</div>
                  <div className="account-info-value is-mono">{user.phone}</div>
                </div>
              )}
              {user.address && (
                <div className="account-info-row">
                  <div className="account-label">Adresse</div>
                  <div className="account-info-value is-address">{user.address}</div>
                </div>
              )}
              <div className="account-info-row">
                <div className="account-label">Rôle</div>
                <span className="account-role">{ROLE_LABEL[user.role] ?? user.role}</span>
              </div>

              <Link href="/contact" className="btn btn-secondary account-btn account-btn-block">
                Modifier mes informations
              </Link>
            </div>
          </article>

          {/* Emails */}
          <article className="account-card">
            <div className="account-card-head">
              <h2 className="account-card-title">Mes emails</h2>
            </div>
            <div className="account-data-body">
              <p className="account-data-text">
                {user.newsletterOptIn
                  ? 'Vous recevez la lettre d’information de l’AMAP : le panier de la semaine, les recettes, les nouvelles des producteurs.'
                  : 'Vous ne recevez pas la lettre d’information de l’AMAP.'}
              </p>
              <p className="account-mail-note">
                Les annonces qui touchent à votre contrat — fermeture de l&apos;AMAP, distribution
                annulée — vous parviennent dans tous les cas.
              </p>
              <div className="account-data-actions">
                <button
                  type="button"
                  className="btn btn-secondary account-btn account-btn-block"
                  onClick={handleNewsletterToggle}
                  disabled={newsletterStatus === 'working'}
                >
                  {newsletterStatus === 'working' && 'Enregistrement…'}
                  {newsletterStatus === 'idle' && (user.newsletterOptIn
                    ? 'Ne plus recevoir la lettre d’information'
                    : 'Recevoir la lettre d’information')}
                </button>
              </div>
            </div>
          </article>

          {/* RGPD */}
          <article className="account-card">
            <div className="account-card-head">
              <h2 className="account-card-title">Mes données</h2>
            </div>
            <div className="account-data-body">
              <p className="account-data-text">
                Vous pouvez récupérer une copie de vos données ou supprimer votre compte à tout
                moment (RGPD, articles 17 et 20).
              </p>
              <div className="account-data-actions">
                <button
                  type="button"
                  className="btn btn-secondary account-btn account-btn-block"
                  onClick={handleExportData}
                  disabled={exportStatus === 'working'}
                >
                  {exportStatus === 'working' && 'Préparation du fichier…'}
                  {exportStatus === 'ready' && 'Fichier prêt — mes-donnees.json'}
                  {exportStatus === 'idle' && 'Exporter mes données'}
                </button>

                {deleteStep === 'idle' ? (
                  <button
                    type="button"
                    className="account-btn-danger-ghost"
                    onClick={() => setDeleteStep('armed')}
                  >
                    Supprimer mon compte
                  </button>
                ) : (
                  <div className="account-danger-panel">
                    <p className="account-danger-text">
                      Action irréversible. Toutes vos données seront supprimées.
                    </p>
                    <div className="field account-danger-field">
                      <label htmlFor="account-delete-password" className="field-label">
                        Votre mot de passe
                      </label>
                      <input
                        id="account-delete-password"
                        type="password"
                        className="input"
                        autoComplete="current-password"
                        value={deletePassword}
                        onChange={(event) => setDeletePassword(event.target.value)}
                        disabled={deleteStep === 'working'}
                        aria-invalid={deleteError ? 'true' : undefined}
                        aria-describedby={deleteError ? 'account-delete-error' : undefined}
                      />
                      {deleteError && (
                        <span id="account-delete-error" className="field-error">{deleteError}</span>
                      )}
                    </div>
                    <div className="account-danger-actions">
                      <button
                        type="button"
                        className="account-btn-danger-solid"
                        onClick={handleDeleteAccount}
                        disabled={deleteStep === 'working' || !deletePassword}
                      >
                        {deleteStep === 'working' ? 'Suppression…' : 'Oui, supprimer définitivement'}
                      </button>
                      <button
                        type="button"
                        className="account-btn-danger-cancel"
                        onClick={cancelDeleteAccount}
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </article>

          {(user.role === 'MEMBER' || user.role === 'VOLUNTEER') && (
            <article className="account-card">
              <div className="account-card-head">
                <h2 className="account-card-title">Espace producteur</h2>
              </div>
              <div className="account-data-body">
                <p className="account-data-text">Votre ferme livre déjà l&apos;AMAP ?</p>
                <div className="account-data-actions">
                  <Link href="/acces-producteur" className="btn btn-secondary account-btn account-btn-block">
                    Demander l&apos;accès
                  </Link>
                </div>
              </div>
            </article>
          )}

          {user.role === 'PRODUCER' && (
            <article className="account-card">
              <div className="account-card-head">
                <h2 className="account-card-title">Espace producteur</h2>
              </div>
              <div className="account-data-body">
                <div className="account-data-actions">
                  <Link href="/espace-producteur" className="btn btn-secondary account-btn account-btn-block">
                    Ouvrir mon espace producteur
                  </Link>
                </div>
              </div>
            </article>
          )}

          {/* Contact collectif */}
          <article className="account-help">
            <div className="account-label">Besoin d&apos;aide</div>
            <p className="account-help-text">
              Une absence imprévue, un panier non retiré, une question sur le contrat : écrivez au
              collectif, on répond sous 48 h.
            </p>
            <a href={`mailto:${CONTACT_EMAIL}`} className="account-help-mail">
              {CONTACT_EMAIL}
            </a>
          </article>
        </div>
      </section>
    </div>
  );
}
