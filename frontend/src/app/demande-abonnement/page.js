'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { euro } from '../../lib/format';
import { splitAddress } from '../../lib/address';
import { useModal } from '../../contexts/ModalContext';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../lib/api';
import logger from '../../lib/logger';
import {
  TYPES,
  readPrefill,
  isClosed,
  selectableType,
  optionLabel,
  offerNotice,
} from '../../lib/subscriptionCalendar';
import '../../styles/public/subscription-request.css';

/* Les formules ouvertes, leur période et leurs prix viennent du serveur, jamais
   d'une copie locale : c'est le même calendrier qui refuse ou accepte la demande. */
const readOffers = (onRead) => api.subscriptionRequests.getCalendar()
  .then((data) => onRead(data.data.offers))
  .catch((error) => logger.error('Erreur récupération calendrier des adhésions:', error));

function SubscriptionRequestPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { showSuccess, showError } = useModal();
  const { user, isAuthenticated, loading: authLoading } = useAuth();

  const [formData, setFormData] = useState({
    ...readPrefill(searchParams),
    message: ''
  });


  /* L'adresse du compte préremplit les champs ; ce que l'adhérent tape par-dessus
     l'emporte. Le compte arrive après le premier rendu, d'où le calcul à la volée. */
  const [addressEdits, setAddressEdits] = useState({});
  const address = { ...splitAddress(user?.address), ...addressEdits };

  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [offers, setOffers] = useState(null);

  useEffect(() => {
    readOffers(setOffers);
  }, []);

  /* Vérifier si user connecté au chargement.

     Le garde attend que le contexte ait tranché. Sans authLoading, le premier
     rendu voit user à null — non pas parce que personne n'est connecté, mais
     parce que la vérification n'est pas revenue — et renvoie au login un adhérent
     parfaitement authentifié. Le défaut ne se voyait pas en navigation interne,
     où le contexte est déjà hydraté ; il frappait les arrivées directes :
     rafraîchir la page, coller l'URL, ouvrir dans un nouvel onglet. */
  useEffect(() => {
    if (authLoading) return;

    if (!isAuthenticated) {
      const pendingRequest = {
        type: formData.type,
        basketSize: formData.basketSize,
        pricingType: formData.pricingType,
        paymentType: formData.paymentType,
        message: formData.message
      };
      sessionStorage.setItem('pendingSubscriptionRequest', JSON.stringify(pendingRequest));

      showError(
        'Connexion requise',
        'Vous devez être connecté pour faire une demande d\'abonnement. Vos choix seront sauvegardés.'
      );

      router.push('/auth/login?redirect=/demande-abonnement');
    }
  }, [
    authLoading,
    isAuthenticated,
    formData.type,
    formData.basketSize,
    formData.pricingType,
    formData.paymentType,
    formData.message,
    router,
    showError,
  ]);

  // Récupérer les données sauvegardées si elles existent
  useEffect(() => {
    if (isAuthenticated) {
      const pendingRequest = sessionStorage.getItem('pendingSubscriptionRequest');
      if (pendingRequest) {
        try {
          const data = JSON.parse(pendingRequest);
          setFormData(prev => ({ ...prev, ...data }));
          sessionStorage.removeItem('pendingSubscriptionRequest');
          showSuccess('Données récupérées', 'Vous pouvez maintenant finaliser votre demande');
        } catch (error) {
          logger.error('Erreur récupération données:', error);
        }
      }
    }
  }, [isAuthenticated, showSuccess]);

  const type = selectableType(formData.type, offers);
  const offer = offers?.[type] ?? null;
  const closed = isClosed(offers, type);
  const notice = offerNotice(offer);
  const currentSubscription = offer?.pricing?.[formData.basketSize] ?? null;
  const isSolidarity = formData.pricingType === 'SOLIDARITY';

  const displayedPrice = currentSubscription
    ? (isSolidarity ? currentSubscription.priceSolidarity : currentSubscription.price)
    : null;

  /* La modalité choisie, telle que le serveur l'a découpée et rédigée.

     Cette page n'écrit plus elle-même l'échelonnement. Elle en tenait sa propre
     version — d'abord le calcul, puis la mise en forme — pendant que le serveur
     en tenait une autre pour le contrat PDF. Les deux tombaient juste, mais
     rédigeaient différemment : « 3 × 365,00 € + 1 × 365,20 € » à l'écran contre
     « 3 chèques de 365 € et 1 chèque de 365,20 € » sur le papier. C'est le même
     engagement, lu à deux minutes d'intervalle par la même personne : il n'y a
     aucune raison qu'il change de mots en chemin. */
  const displayedInstallments = (isSolidarity
    ? currentSubscription?.installmentsSolidarity
    : currentSubscription?.installments)?.[formData.paymentType] ?? null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const handleAddressChange = (e) => {
    const { name, value } = e.target;
    setAddressEdits(prev => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const newErrors = {};
    const postalCode = address.postalCode.trim();
    if (!address.street.trim()) newErrors.street = 'Adresse requise';
    if (!postalCode) newErrors.postalCode = 'Code postal requis';
    else if (!/^\d{5}$/.test(postalCode)) newErrors.postalCode = 'Code postal invalide (5 chiffres)';
    if (!address.city.trim()) newErrors.city = 'Ville requise';

    if (!formData.type) newErrors.type = 'Veuillez sélectionner un type d\'abonnement';
    if (!formData.basketSize) newErrors.basketSize = 'Veuillez sélectionner une taille de panier';
    if (!formData.pricingType) newErrors.pricingType = 'Veuillez sélectionner un type de tarification';
    if (!formData.paymentType) newErrors.paymentType = 'Veuillez choisir une modalité de paiement';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      if (newErrors.paymentType) {
        showError(
          'Modalité de paiement requise',
          'Veuillez choisir une modalité de paiement dans le récapitulatif avant d\'envoyer votre demande.'
        );
      }
      return;
    }

    try {
      setLoading(true);

      await api.subscriptionRequests.submitRequest({
        type,
        basketSize: formData.basketSize,
        pricingType: formData.pricingType,
        paymentType: formData.paymentType,
        message: formData.message,
        street: address.street,
        postalCode,
        city: address.city
      });

      setSubmitted(true);
      showSuccess('Succès', 'Demande envoyée avec succès !');
    } catch (error) {
      showError(
        'Erreur',
        error.message || 'Une erreur est survenue lors de l\'envoi de votre demande'
      );
      // Une formule peut fermer pendant que la page est ouverte : le formulaire relit le calendrier.
      if (error.status === 409) readOffers(setOffers);
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="subrequest-page">
        <div className="container">
          <div className="subrequest-done">
            <p className="eyebrow">Demande enregistrée</p>
            <h1 className="subrequest-title">C’est envoyé.</h1>
            <p className="subrequest-lede">
              Nous avons bien reçu votre demande d’abonnement. L’équipe vous recontacte
              par email ou par téléphone pour finaliser votre inscription.
            </p>

            <ol className="numbered-steps numbered-steps-ruled subrequest-done-steps">
              <li className="numbered-step">
                <span className="numbered-step-number">01</span>
                <span className="numbered-step-text">Nous étudions votre demande, sous 48 heures.</span>
              </li>
              <li className="numbered-step">
                <span className="numbered-step-number">02</span>
                <span className="numbered-step-text">Nous vous contactons pour valider les informations.</span>
              </li>
              <li className="numbered-step">
                <span className="numbered-step-number">03</span>
                <span className="numbered-step-text">Vous remettez votre règlement par chèque.</span>
              </li>
              <li className="numbered-step">
                <span className="numbered-step-number">04</span>
                <span className="numbered-step-text">Votre abonnement est activé, et vous recevez votre premier panier au premier mercredi de votre contrat.</span>
              </li>
            </ol>

            <div className="subrequest-done-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => router.push('/')}>
                Retour à l’accueil
              </button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => router.push('/panier-semaine')}>
                Voir le panier de la semaine
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="subrequest-page">
      <div className="container">
        <div className="subrequest-head">
          <p className="eyebrow">Rejoindre l’AMAP</p>
          <h1 className="subrequest-title">Demande d’abonnement.</h1>
          <p className="subrequest-lede">
            Choisissez votre formule et votre modalité de règlement. Nous vous
            recontactons ensuite pour finaliser l’inscription — rien n’est prélevé
            à cette étape.
          </p>
        </div>

        <div className="subrequest-layout">
          <form onSubmit={handleSubmit} noValidate>
            <section className="subrequest-section">
              <h2 className="eyebrow">Votre formule</h2>

              <div className="subrequest-fields">
                <div className="field">
                  <label className="field-label" htmlFor="type">
                    Type d’abonnement <span className="field-required">*</span>
                  </label>
                  <select
                    id="type"
                    name="type"
                    className="select"
                    value={type}
                    onChange={handleChange}
                    aria-describedby={notice ? 'req-type-hint' : undefined}
                  >
                    {TYPES.map((value) => (
                      <option key={value} value={value} disabled={isClosed(offers, value)}>
                        {optionLabel(value, offers?.[value])}
                      </option>
                    ))}
                  </select>
                  {notice && <span id="req-type-hint" className="field-hint">{notice}</span>}
                  {errors.type && <span className="field-error">{errors.type}</span>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="basketSize">
                    Taille du panier <span className="field-required">*</span>
                  </label>
                  <select id="basketSize" name="basketSize" className="select" value={formData.basketSize} onChange={handleChange}>
                    <option value="SMALL">Petit panier — 2 à 4 kg</option>
                    <option value="LARGE">Grand panier — 6 à 8 kg</option>
                  </select>
                  {errors.basketSize && <span className="field-error">{errors.basketSize}</span>}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="pricingType">
                    Tarification <span className="field-required">*</span>
                  </label>
                  <select id="pricingType" name="pricingType" className="select" value={formData.pricingType} onChange={handleChange}>
                    <option value="NORMAL">Tarif normal — 100 %</option>
                    <option value="SOLIDARITY">Tarif solidaire — 20 %</option>
                  </select>
                  <span className="field-hint">
                    Votre demande est étudiée après réception du formulaire.
                  </span>
                  {errors.pricingType && <span className="field-error">{errors.pricingType}</span>}
                </div>
              </div>
            </section>

            {user && (
              <section className="subrequest-section">
                <h2 className="eyebrow">Vos informations</h2>

                <div className="split-list subrequest-identity">
                  <div className="split-row">
                    <span className="split-label">Nom</span>
                    <span className="split-value">{user.firstName} {user.lastName}</span>
                  </div>
                  <div className="split-row">
                    <span className="split-label">Email</span>
                    <span className="split-value">{user.email}</span>
                  </div>
                  {user.phone && (
                    <div className="split-row">
                      <span className="split-label">Téléphone</span>
                      <span className="split-value">{user.phone}</span>
                    </div>
                  )}
                </div>

                <p className="field-hint subrequest-identity-note">
                  Ces informations viennent de votre compte. Pour les modifier,
                  rendez-vous dans <Link href="/compte" className="link-underline">Mon compte</Link>.
                </p>
              </section>
            )}

            <section className="subrequest-section">
              <h2 className="eyebrow">Votre adresse</h2>

              <div className="subrequest-fields">
                <div className="field">
                  <label className="field-label" htmlFor="street">
                    Adresse <span className="field-required">*</span>
                  </label>
                  <input
                    type="text"
                    id="street"
                    name="street"
                    className={`input ${errors.street ? 'input-error' : ''}`}
                    value={address.street}
                    onChange={handleAddressChange}
                    placeholder="12 rue des Fleurs"
                    maxLength={200}
                    required
                    aria-required="true"
                    autoComplete="street-address"
                    aria-describedby={errors.street ? 'req-street-error' : 'req-address-hint'}
                  />
                  {errors.street && <span id="req-street-error" className="field-error">{errors.street}</span>}
                </div>

                <div className="subrequest-row-address">
                  <div className="field">
                    <label className="field-label" htmlFor="postalCode">
                      Code postal <span className="field-required">*</span>
                    </label>
                    <input
                      type="text"
                      id="postalCode"
                      name="postalCode"
                      inputMode="numeric"
                      className={`input input-mono ${errors.postalCode ? 'input-error' : ''}`}
                      value={address.postalCode}
                      onChange={handleAddressChange}
                      placeholder="92140"
                      maxLength={5}
                      required
                      aria-required="true"
                      autoComplete="postal-code"
                      aria-describedby={errors.postalCode ? 'req-postalCode-error' : undefined}
                    />
                    {errors.postalCode && <span id="req-postalCode-error" className="field-error">{errors.postalCode}</span>}
                  </div>

                  <div className="field">
                    <label className="field-label" htmlFor="city">
                      Ville <span className="field-required">*</span>
                    </label>
                    <input
                      type="text"
                      id="city"
                      name="city"
                      className={`input ${errors.city ? 'input-error' : ''}`}
                      value={address.city}
                      onChange={handleAddressChange}
                      placeholder="Clamart"
                      maxLength={100}
                      required
                      aria-required="true"
                      autoComplete="address-level2"
                      aria-describedby={errors.city ? 'req-city-error' : undefined}
                    />
                    {errors.city && <span id="req-city-error" className="field-error">{errors.city}</span>}
                  </div>
                </div>
              </div>

              <p id="req-address-hint" className="field-hint subrequest-identity-note">
                Elle sert à établir votre contrat d’adhésion.
              </p>
            </section>

            <section className="subrequest-section">
              <h2 className="eyebrow">Message</h2>

              <div className="field">
                <label className="field-label" htmlFor="message">
                  Informations complémentaires, questions
                </label>
                <textarea
                  id="message"
                  name="message"
                  className="textarea"
                  value={formData.message}
                  onChange={handleChange}
                  rows="4"
                  placeholder="Allergies, préférences, disponibilités…"
                />
              </div>
            </section>

            <div className="subrequest-submit-zone">
              <button type="submit" className="form-submit" disabled={loading || closed}>
                {loading ? 'Envoi en cours…' : 'Envoyer ma demande'}
              </button>
              <p className="form-note">
                Les champs marqués d’une astérisque sont obligatoires. Vos données servent
                uniquement au traitement de votre demande d’abonnement.
              </p>
            </div>
          </form>

          {/* La colonne ne garde que ce qui sert pendant la saisie : le
              récapitulatif, qui recalcule le prix à chaque choix, et la carte
              qui répond à ce prix. Le contexte à lire une fois — distribution
              et prochaines étapes — descend sous le formulaire. C'est ce qui
              permet à l'aside entier de coller, comme sur la FAQ et les
              mentions légales : un aside plus haut que la fenêtre n'a aucune
              amplitude et ne colle jamais. */}
          <aside className="subrequest-side">
            <div className="side-card">
              <div className="side-card-head">
                <h2 className="side-card-title">Récapitulatif</h2>
              </div>
              <div className="side-card-body">
                <div className="side-block">
                  <div className="split-list">
                    <div className="split-row">
                      <span className="split-label">Formule</span>
                      <span className="split-value">{currentSubscription?.name ?? '—'}</span>
                    </div>
                    <div className="split-row">
                      <span className="split-label">Poids</span>
                      <span className="split-value">{currentSubscription?.weight ?? '—'}</span>
                    </div>
                    <div className="split-row">
                      <span className="split-label">Livraisons</span>
                      <span className="split-value">
                        {currentSubscription ? `${currentSubscription.weeks} paniers` : '—'}
                      </span>
                    </div>
                    <div className="split-row subrequest-price-row">
                      <span className="split-label">
                        {formData.pricingType === 'SOLIDARITY' ? 'Tarif solidaire' : 'Tarif normal'}
                      </span>
                      <span className="split-value">
                        {displayedPrice !== null ? euro(displayedPrice) : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="side-block">
                  <p className="side-block-label">Modalité de règlement</p>
                  <select
                    id="paymentType"
                    name="paymentType"
                    className="select"
                    value={formData.paymentType}
                    onChange={handleChange}
                    aria-label="Modalité de règlement"
                  >
                    <option value="" disabled>Choisissez une modalité *</option>
                    <option value="1">1 chèque — règlement intégral</option>
                    <option value="2">2 chèques — 2 mois d’intervalle</option>
                    <option value="4">4 chèques — 2 mois d’intervalle</option>
                  </select>
                  {errors.paymentType && <span className="field-error">{errors.paymentType}</span>}
                  {displayedInstallments && (
                    <p className="subrequest-breakdown">
                      {displayedInstallments.text}
                    </p>
                  )}
                </div>

                <div className="side-block">
                  {/* Insécables autour des guillemets : sans elles, le chevron
                      fermant se retrouve seul en début de ligne, la colonne
                      étant étroite. */}
                  <p className="subrequest-note">
                    Le règlement se fait après validation de votre demande, par chèque
                    à l’ordre de «&nbsp;Aux P’tits Pois&nbsp;».
                  </p>
                </div>
              </div>
            </div>

            {/* Carte forêt, posée juste sous le prix : c'est là que naît
                l'objection qu'elle désamorce. Même rôle que sur le panier
                hebdomadaire, le contact et la FAQ — une question anticipée,
                une sortie. */}
            <div className="forest-card subrequest-solidarity">
              <p className="eyebrow">Ce montant vous arrête ?</p>
              <p className="forest-card-text">
                En partenariat avec le Secours Catholique, le tarif solidaire ramène
                votre part à 20 % du prix. Sans dossier lourd, et sans aucune
                distinction le jour de la distribution.
              </p>
              <Link href="/contact" className="forest-card-link">
                Nous en parler
              </Link>
            </div>
          </aside>
        </div>

        {/* Contexte à lire une fois, sous le formulaire : la distribution et la
            suite du parcours ne servent pas à remplir les champs. */}
        <section className="subrequest-context">
          <div>
            <h2 className="eyebrow">La distribution</h2>
            <p className="subrequest-info-text">Chaque mercredi, de 18h15 à 19h15.</p>
            <p className="subrequest-info-text">
              À la Paroisse Saint-François-de-Sales, à Clamart. Les légumes sont remis en
              main propre, et c&apos;est la récolte qui décide du contenu de chaque panier.
            </p>
          </div>

          <div>
            <h2 className="eyebrow">Ce qui se passe ensuite</h2>
            <ol className="numbered-steps numbered-steps-ruled">
              <li className="numbered-step">
                <span className="numbered-step-number">01</span>
                <span className="numbered-step-text">Validation de votre demande</span>
              </li>
              <li className="numbered-step">
                <span className="numbered-step-number">02</span>
                <span className="numbered-step-text">Contact par email ou téléphone</span>
              </li>
              <li className="numbered-step">
                <span className="numbered-step-number">03</span>
                <span className="numbered-step-text">Règlement de l’abonnement</span>
              </li>
              <li className="numbered-step">
                <span className="numbered-step-number">04</span>
                <span className="numbered-step-text">Activation et premier panier</span>
              </li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <SubscriptionRequestPage />
    </Suspense>
  );
}
