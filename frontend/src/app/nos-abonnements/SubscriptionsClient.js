'use client';

import { useState } from 'react';
import Link from 'next/link';
import { SIZES, SUBSCRIPTIONS } from '../../constants/subscriptions';
import { isClosed, offerNotice } from '../../lib/subscriptionCalendar';
import '../../styles/public/subscriptions.css';

/* Formatage maison plutôt qu'Intl : le rendu doit être identique côté serveur
   et côté navigateur, sans quoi React signale une divergence d'hydratation.
   Sans grille (API muette), un tiret plutôt qu'un prix inventé. */
function euro(value) {
  if (typeof value !== 'number') return '—';
  const [whole, cents] = value.toFixed(2).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${cents} €`;
}

// `pricing` : les prix de chaque formule telle qu'elle se vend aujourd'hui, lus au serveur.
// `offers` : le calendrier des adhésions. `season` : l'année de l'annuel en vente.
export default function SubscriptionsClient({ pricing, offers, season }) {
  const [selectedSize, setSelectedSize] = useState('LARGE');

  const size = SIZES[selectedSize];
  const plans = SUBSCRIPTIONS.filter(sub => sub.size === selectedSize);
  const weeklyPrice = pricing?.ANNUAL?.[selectedSize]?.weeklyPrice;

  return (
    <div className="subscriptions-page">

      {/* Hero */}
      <section className="container subs-hero">
        <div>
          <div className="eyebrow">Adhésion · saison {season}</div>
          <h1 className="subs-title">On s&apos;engage à l&apos;année, des deux côtés.</h1>
          <p className="subs-lede">
            Vous réservez votre part de récolte pour 49 semaines ; le maraîcher sait ce
            qu&apos;il sème. C&apos;est tout le principe d&apos;une AMAP — et c&apos;est ce
            qui rend le prix stable.
          </p>
        </div>

        <dl className="facts">
          <div className="fact">
            <dt className="fact-value">49</dt>
            <dd className="fact-label">distributions par an, hors fermetures collectives</dd>
          </div>
          <div className="fact">
            <dt className="fact-value">2</dt>
            <dd className="fact-label">semaines de pause par foyer et par an</dd>
          </div>
        </dl>
      </section>

      {/* Bandeau solidaire */}
      <section className="band-forest">
        <div className="container subs-solidarity">
          <div className="eyebrow eyebrow-on-forest">AMAP solidaire</div>
          <p className="subs-solidarity-text">
            En partenariat avec le Secours Catholique, une partie de la distribution est
            réservée à celles et ceux qui en ont besoin. Ces adhérents règlent une part
            allégée du prix ; le reste est pris en charge par le Secours Catholique.
          </p>
          <Link href="/contact" className="btn btn-ghost-forest subs-solidarity-cta">
            Nous en parler
          </Link>
        </div>
      </section>

      {/* Formules */}
      <section id="formules" className="container subs-plans">
        <div className="subs-plans-head">
          <div>
            <div className="eyebrow">Étape 1 · la taille du panier</div>
            <h2 className="section-display">Deux volumes, un même contenu.</h2>
          </div>
          <div className="size-switch" role="group" aria-label="Choisir la taille du panier">
            {Object.entries(SIZES).map(([key, value]) => (
              <button
                key={key}
                type="button"
                className={`size-pill ${key === selectedSize ? 'is-active' : ''}`}
                aria-pressed={key === selectedSize}
                onClick={() => setSelectedSize(key)}
              >
                {value.label}
              </button>
            ))}
          </div>
        </div>

        <div className="subs-summary">
          <div className="subs-summary-card">
            <div className="subs-summary-label">Votre sélection</div>
            <div>
              <div className="subs-summary-name">{size.name}</div>
              <div className="subs-summary-meta">{size.weight} · {size.hint}</div>
            </div>
          </div>
          <div className="subs-summary-card">
            <div className="subs-summary-label">Soit</div>
            <div>
              <div className="subs-summary-price">{euro(weeklyPrice)} / semaine</div>
              <div className="subs-summary-note">au tarif normal, sur l&apos;abonnement annuel</div>
            </div>
          </div>
        </div>

        <div className="subs-plans-head subs-step-two">
          <div>
            <div className="eyebrow">Étape 2 · la durée d&apos;engagement</div>
            <h2 className="section-display">Choisissez votre formule.</h2>
          </div>
        </div>

        <div className="subs-grid">
          {plans.map(plan => {
            const prices = pricing?.[plan.type]?.[plan.size];
            const weeksLabel = `sur ${plan.weeks} semaines`;
            const closed = isClosed(offers, plan.type);
            const notice = offerNotice(offers?.[plan.type]);
            const tag = closed
              ? 'Inscriptions fermées'
              : plan.recommended ? 'Le plus choisi' : 'Ouvert aux inscriptions';

            return (
              <article
                key={plan.id}
                className={`plan-card${plan.recommended ? ' is-recommended' : ''}${closed ? ' is-closed' : ''}`}
              >
                <div className="plan-flag">{tag}</div>
                <div className="eyebrow plan-duration">{plan.duration}</div>
                <h3 className="plan-name">{plan.name}</h3>
                {plan.subtitle && <p className="plan-subtitle">{plan.subtitle}</p>}

                <div className="plan-prices">
                  <div className="plan-price">
                    <div className="eyebrow plan-price-label">Tarif normal</div>
                    <div className="plan-price-value">{euro(prices?.price)}</div>
                    <div className="plan-price-weeks">{weeksLabel}</div>
                  </div>
                  <div className="plan-price is-solidarity">
                    <div className="eyebrow plan-price-label">Tarif solidaire</div>
                    <div className="plan-price-value">{euro(prices?.priceSolidarity)}</div>
                    <div className="plan-price-weeks">{weeksLabel}</div>
                  </div>
                </div>

                <div className="plan-features">
                  {plan.features.map(feature => (
                    <div className="plan-feature" key={feature}>
                      <span className="plan-dot" aria-hidden="true" />
                      <span>{feature}</span>
                    </div>
                  ))}
                </div>

                {notice && <p className="plan-window">{notice}</p>}

                {closed ? (
                  <span className="plan-cta is-disabled" aria-disabled="true">
                    Disponible ultérieurement
                  </span>
                ) : (
                  <Link
                    href={`/demande-abonnement?type=${plan.type}&size=${plan.size}`}
                    className="plan-cta"
                  >
                    Faire une demande
                  </Link>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Informations pratiques */}
      <section className="band-sand">
        <div className="container subs-practical">
          <div className="eyebrow">Informations pratiques</div>
          <h2 className="section-display subs-practical-title">
            Ce qu&apos;il faut savoir avant de signer.
          </h2>

          <ol className="steps">
            <li className="step">
              <div className="step-rule">
                <span className="step-number">01</span>
                <span className="step-line" aria-hidden="true" />
              </div>
              <h3 className="step-title">Distribution</h3>
              <p className="step-text subs-step-text">
                Chaque mercredi de <span className="mono-strong">18h15 à 19h15</span>. Un
                panier non retiré est redistribué le soir même.
              </p>
              <p className="subs-address">
                Paroisse Saint-François-de-Sales<br />
                340 avenue du Général de Gaulle<br />
                92140 Clamart
              </p>
            </li>
            <li className="step">
              <div className="step-rule">
                <span className="step-number">02</span>
                <span className="step-line" aria-hidden="true" />
              </div>
              <h3 className="step-title">Composition</h3>
              <p className="step-text">
                Le panier est composé chaque semaine par le producteur selon les légumes de
                saison disponibles. La composition est publiée avant chaque distribution —
                pas de choix à la carte, c&apos;est la récolte qui décide.
              </p>
            </li>
            <li className="step">
              <div className="step-rule">
                <span className="step-number">03</span>
                <span className="step-line" aria-hidden="true" />
              </div>
              <h3 className="step-title">Paiement</h3>
              <p className="step-text">
                Le règlement s&apos;échelonne en plusieurs fois sur l&apos;année. Nous vous
                précisons les moyens de paiement acceptés lors de la signature du contrat.
              </p>
            </li>
          </ol>
        </div>
      </section>

      {/* Demande */}
      <section id="demande" className="container subs-cta">
        <div className="subs-cta-card">
          <div>
            <h2 className="subs-cta-title">Envie de rejoindre l&apos;AMAP ?</h2>
            <p className="subs-cta-text">
              Remplissez la demande en deux minutes et nous revenons vers vous pour le
              contrat et le règlement. Aucune somme n&apos;est engagée avant cet échange.
            </p>
          </div>
          <div className="subs-cta-actions">
            <Link href="/demande-abonnement" className="btn btn-primary btn-lg">
              Faire ma demande
            </Link>
            <Link href="/panier-semaine" className="btn btn-secondary btn-lg">
              Voir un panier type
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
