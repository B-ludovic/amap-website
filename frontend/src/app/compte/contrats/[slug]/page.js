'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../../../contexts/AuthContext';
import { useModal } from '../../../../contexts/ModalContext';
import api from '../../../../lib/api';
import { CONTACT_EMAIL } from '../../../../constants/association';
import {
  CONTACT_PHRASE,
  REQUEST_NEEDED,
  REQUEST_WAITING,
  acceptedState,
  cancelledNote,
  producerLines,
  rejectedNote,
  reopenedPageNote,
} from '../../../../lib/extraContracts';
import { count, deliveryDay, euroCents, groupByFamily } from '../../../../lib/extraContractSeasons';
import {
  cellKey,
  cellsTotal,
  cleanQuantity,
  memberPayments,
  orderLines,
  orderPageState,
  paymentPlan,
  paymentSentence,
  paymentTerms,
  quantitiesFromOrder,
  shortDay,
} from '../../../../lib/extraContractOrder';
import { TRANSFER_OPEN, openMethod } from '../../../../lib/payments';
import { dayMonthYearLong, time } from '../../../../lib/format';
import ExtraOrderDetail from '../../../../components/account/ExtraOrderDetail';
import ExtraPaymentsList from '../../../../components/account/ExtraPaymentsList';
import '../../../../styles/public/compte.css';
import '../../../../styles/public/subscription-request.css';
import '../../../../styles/public/extra-contract-order.css';

const FORM_ID = 'extra-order-form';
const mailtoFor = (label) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(label)}`;
const METHODS = { CHEQUE: 'Chèque', TRANSFER: 'Virement' };
const NO_METHOD = 'Choisissez un moyen de règlement.';
const AGREEMENT = 'J’ai lu le contrat et je l’accepte';
const UNCHECKED = `Cochez «\u00a0${AGREEMENT}\u00a0» pour valider votre contrat.`;
const PREVIEW_FAILED = 'Le contrat n’a pas pu être préparé. Réessayez dans un instant.';

const REQUEST_REQUIRED = 'REQUEST_REQUIRED';

async function readAll(slug) {
  const [season, contracts] = await Promise.all([
    api.extraContracts.getOpenSeason(slug).then(
      (response) => response.data.season,
      (error) => {
        if (error.code === REQUEST_REQUIRED) return REQUEST_REQUIRED;
        throw error;
      },
    ),
    api.extraContracts.getMine(),
  ]);
  return {
    season: season === REQUEST_REQUIRED ? null : season,
    requestRequired: season === REQUEST_REQUIRED,
    contract: contracts.data.find((contract) => contract.slug === slug) ?? null,
  };
}

// Adresse inconnue ou contrat éteint : le serveur répond 404.
const failureOf = (error) => (error.status === 404 ? 'MISSING' : 'READ');

function Panel({ eyebrow, title, children, action = null }) {
  return (
    <div className="subrequest-page">
      <div className="container">
        <div className="subrequest-done">
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="subrequest-title">{title}</h1>
          {children}
          <div className="subrequest-done-actions">
            {action}
            <Link href="/compte" className="btn btn-secondary btn-lg">Retour à mon compte</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ContratPage() {
  const { slug } = useParams();
  const router = useRouter();
  const { user, loading, isAuthenticated } = useAuth();
  const { showConfirm } = useModal();

  const [data, setData] = useState(null);
  const [failure, setFailure] = useState(null);
  const [quantities, setQuantities] = useState({});
  const [paymentMethod, setPaymentMethod] = useState(null);
  const [paymentCount, setPaymentCount] = useState(1);
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState('');
  // Le contrat rempli et la commande telle qu'il la montre : c'est elle qui se signe.
  const [review, setReview] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [sent, setSent] = useState(null);

  useEffect(() => {
    if (!loading && !isAuthenticated) router.push('/auth/login');
  }, [isAuthenticated, loading, router]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    let cancelled = false;
    readAll(slug)
      .then((next) => {
        if (cancelled) return;
        // Un contrat renvoyé en correction rouvre le formulaire tel qu'il était signé.
        const order = next.contract?.myOrder;
        if (order?.status === 'REOPENED') {
          setQuantities(quantitiesFromOrder(order));
          setPaymentMethod(openMethod(order.paymentMethod));
          setPaymentCount(order.paymentCount);
          setNotes(order.notes ?? '');
        }
        setData(next);
      })
      .catch((error) => { if (!cancelled) setFailure(failureOf(error)); });
    return () => { cancelled = true; };
  }, [isAuthenticated, slug]);

  const reload = useCallback(async () => {
    try {
      setData(await readAll(slug));
    } catch (error) {
      setFailure(failureOf(error));
    }
  }, [slug]);

  if (loading || !user || (!data && !failure)) {
    return (
      <div className="subrequest-page">
        <div className="container"><p className="subrequest-lede">Chargement…</p></div>
      </div>
    );
  }

  if (failure === 'READ') {
    return (
      <Panel eyebrow="Contrat" title="Lecture impossible.">
        <p className="subrequest-lede">Le contrat n’a pas pu être chargé. Réessayez dans un instant.</p>
      </Panel>
    );
  }

  if (failure === 'MISSING' || !data.contract) {
    return (
      <Panel eyebrow="Contrat" title="Contrat introuvable.">
        <p className="subrequest-lede">Ce contrat n’existe pas ou n’est plus proposé aux adhérents.</p>
      </Panel>
    );
  }

  const { season } = data;
  const contractLabel = data.contract.label;
  const mailto = mailtoFor(contractLabel);

  const download = async (order) => {
    setDownloading(true);
    setFeedback('');
    try {
      await api.extraContracts.downloadContract(order);
    } catch (error) {
      setFeedback(error.message);
    }
    setDownloading(false);
  };

  const downloadButton = (order) => (
    <button type="button" className="btn btn-primary btn-lg" onClick={() => download(order)} disabled={downloading}>
      {downloading ? 'Préparation du PDF…' : 'Télécharger mon contrat'}
    </button>
  );

  if (sent) {
    return (
      <Panel eyebrow="Contrat validé" title="C’est signé." action={downloadButton(sent)}>
        <p className="subrequest-lede">
          Votre contrat n° {sent.number}, de {euroCents(sent.totalCents)}, est validé depuis
          le {dayMonthYearLong(sent.signedAt)} à {time(sent.signedAt)} : c’est votre contrat avec
          la ferme. Le récapitulatif vous est envoyé par email.
        </p>
        <ExtraPaymentsList payments={memberPayments(sent)} />
        <p className="extra-order-feedback" role="status">{feedback}</p>
      </Panel>
    );
  }

  const view = orderPageState({ ...data, emailVerified: user.emailVerified });

  if (view.state === 'CLOSED') {
    return (
      <Panel eyebrow={contractLabel} title="Pas de commande en cours.">
        <p className="subrequest-lede">Ce contrat n’est pas ouvert aux commandes pour l’instant.</p>
      </Panel>
    );
  }

  // Sans accord, la saison ouverte n'est connue que par la liste des contrats.
  const title = `${(view.order?.season ?? season ?? data.contract.season).label}.`;

  if (view.state === 'ACCEPTED') {
    const { order } = view;
    const { standing, terms } = acceptedState(order);
    return (
      <Panel eyebrow={contractLabel} title={title} action={downloadButton(order)}>
        <p className="subrequest-lede">
          Votre contrat n° {order.number}, de {euroCents(order.totalCents)}, {standing} : c’est votre
          contrat avec la ferme, {terms} en {paymentTerms(order, order.season.chequePayee)}.
          Pour le modifier, <a href={mailto}>écrivez à l’AMAP</a>.
        </p>
        <ExtraPaymentsList payments={memberPayments(order)} />
        <div className="extra-order-recap">
          <ExtraOrderDetail lines={order.lines} headingLevel={2} />
        </div>
        <p className="extra-order-feedback" role="status">{feedback}</p>
      </Panel>
    );
  }

  if (view.state === 'PENDING') {
    const { order } = view;
    const withdraw = () => showConfirm(
      'Retirer votre commande pour la modifier ?',
      'Le formulaire se rouvre avec vos quantités ; la nouvelle commande prend les prix du jour.',
      async () => {
        setFeedback('');
        try {
          await api.extraContracts.withdrawOrder(order.id);
          setQuantities(quantitiesFromOrder(order));
          setPaymentMethod(openMethod(order.paymentMethod));
          setPaymentCount(order.paymentCount);
          setNotes(order.notes ?? '');
        } catch (error) {
          setFeedback(error.message);
        }
        await reload();
      }
    );
    return (
      <Panel
        eyebrow={contractLabel}
        title={title}
        action={(
          <button type="button" className="btn btn-primary btn-lg" onClick={withdraw}>
            Retirer pour la modifier
          </button>
        )}
      >
        <p className="subrequest-lede">
          Votre commande du {dayMonthYearLong(order.createdAt)}, de {euroCents(order.totalCents)},
          attend la validation de l’équipe.
        </p>
        <div className="extra-order-recap">
          <ExtraOrderDetail lines={order.lines} headingLevel={2} />
        </div>
        <p className="extra-order-feedback" role="status">{feedback}</p>
      </Panel>
    );
  }

  if (view.state === 'REQUEST') {
    return (
      <Panel eyebrow={contractLabel} title={title}>
        <p className="subrequest-lede">
          {view.waiting ? REQUEST_WAITING : `${view.cancelled ? `${cancelledNote(view.cancelled)} ` : ''}${REQUEST_NEEDED}`}
        </p>
      </Panel>
    );
  }

  if (view.state === 'CONTACT') {
    return (
      <Panel eyebrow={contractLabel} title={title}>
        <p className="subrequest-lede">{CONTACT_PHRASE} <a href={mailto}>Écrire à l’AMAP</a></p>
      </Panel>
    );
  }

  if (view.state === 'UNVERIFIED') {
    return (
      <Panel eyebrow={contractLabel} title={title}>
        <p className="subrequest-lede">
          Confirmez votre adresse email avant de commander : le lien se renvoie depuis votre compte.
        </p>
      </Panel>
    );
  }

  if (view.state === 'NO_DATES') {
    return (
      <Panel eyebrow={contractLabel} title={title}>
        <p className="subrequest-lede">Toutes les livraisons de cette saison sont passées.</p>
      </Panel>
    );
  }

  const groups = groupByFamily(season.products);
  const total = cellsTotal(season.products, season.dates, quantities).cents;
  const plan = paymentPlan(season, quantities, paymentCount);

  const setQuantity = (productId, dateId, value) => {
    setQuantities((current) => ({ ...current, [cellKey(productId, dateId)]: cleanQuantity(value) }));
  };

  const preview = async (event) => {
    event.preventDefault();
    const order = {
      seasonId: season.id,
      paymentMethod,
      paymentCount: plan.count,
      notes,
      expectedTotalCents: total,
      lines: orderLines(season, quantities),
    };
    if (!order.lines.length) {
      setFeedback('Choisissez au moins un produit.');
      return;
    }
    if (!paymentMethod) {
      setFeedback(NO_METHOD);
      return;
    }
    setSending(true);
    setFeedback('');
    try {
      const response = await api.extraContracts.previewOrder(slug, order);
      setAgreed(false);
      setReview({ html: response.data.html, order });
      window.scrollTo(0, 0);
    } catch (error) {
      setFeedback(error.status && error.status < 500 ? error.message : PREVIEW_FAILED);
      // Saison, prix ou commande ont bougé : la page relit tout, les quantités saisies restent.
      if (error.status === 409 || error.status === 403) await reload();
    } finally {
      setSending(false);
    }
  };

  const sign = async () => {
    if (!agreed) {
      setFeedback(UNCHECKED);
      return;
    }
    setSending(true);
    setFeedback('');
    try {
      const response = await api.extraContracts.createOrder(slug, { ...review.order, signed: true });
      setSent(response.data);
      window.scrollTo(0, 0);
    } catch (error) {
      setFeedback(error.message);
      // Bougé depuis la relecture : retour à la grille relue.
      if (error.status === 409 || error.status === 403) {
        setReview(null);
        await reload();
      }
    } finally {
      setSending(false);
    }
  };

  const paymentNotes = (
    <>
      <p className="subrequest-note extra-order-payment">{paymentSentence(paymentMethod, plan, season.chequePayee)}</p>
      {paymentMethod === 'TRANSFER' && (
        <p className="subrequest-note extra-order-payment">
          L’équipe vous communique ses coordonnées bancaires&nbsp;; votre numéro de contrat sert de libellé.
        </p>
      )}
    </>
  );

  if (review) {
    return (
      <div className="subrequest-page">
        <div className="container">
          <div className="subrequest-head">
            <p className="eyebrow">{contractLabel} · {season.producer.name}</p>
            <h1 className="subrequest-title">{title}</h1>
            <p className="subrequest-lede">
              Relisez votre contrat rempli. Son numéro, le lieu et la date s’y inscrivent à la
              signature&nbsp;; la case «&nbsp;Signature de l’adhérent&nbsp;» reste celle du contrat imprimé.
            </p>
          </div>

          <div className="subrequest-layout">
            <iframe title="Aperçu de votre contrat" className="extra-order-preview" sandbox="" srcDoc={review.html} />

            <aside className="subrequest-side">
              <div className="side-card">
                <div className="side-card-head">
                  <h2 className="side-card-title">Récapitulatif</h2>
                </div>
                <div className="side-card-body">
                  <div className="side-block">
                    <div className="split-list">
                      <div className="split-row subrequest-price-row">
                        <span className="split-label">Total du contrat</span>
                        <span className="split-value">{euroCents(review.order.expectedTotalCents)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="side-block">
                    <p className="side-block-label">Règlement</p>
                    {paymentNotes}
                  </div>

                  <div className="side-block extra-order-submit">
                    <label className="extra-order-agree">
                      <input
                        type="checkbox"
                        className="extra-order-agree-box"
                        checked={agreed}
                        onChange={(event) => {
                          setAgreed(event.target.checked);
                          setFeedback((current) => (current === UNCHECKED ? '' : current));
                        }}
                        disabled={sending}
                      />
                      <span>{AGREEMENT}</span>
                    </label>
                    <button type="button" className="form-submit" onClick={sign} disabled={sending}>
                      {sending ? 'Signature en cours…' : 'M’engager à payer cette commande'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        setReview(null);
                        setFeedback('');
                      }}
                      disabled={sending}
                    >
                      Modifier ma commande
                    </button>
                    <p className="extra-order-feedback" role="status">{feedback}</p>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="subrequest-page">
      <div className="container">
        <div className="subrequest-head">
          <p className="eyebrow">{contractLabel} · {season.producer.name}</p>
          <h1 className="subrequest-title">{title}</h1>
          <p className="subrequest-lede">
            Indiquez une quantité par produit et par livraison ; elle peut changer d’une livraison
            à l’autre. Vous relisez ensuite votre contrat rempli avant de le signer : il est validé
            à la signature, c’est votre contrat avec la ferme.
          </p>
          {view.rejected && <p className="extra-order-rejected">{rejectedNote(view.rejected)}</p>}
          {view.reopened && <p className="extra-order-rejected">{reopenedPageNote(view.reopened)}</p>}
        </div>

        <div className="subrequest-layout">
          <form id={FORM_ID} onSubmit={preview} noValidate>
            <section className="subrequest-section">
              <h2 className="eyebrow">Produits</h2>
              <div className="extra-order-families">
                {groups.map((group) => {
                  const picked = cellsTotal(group.products, season.dates, quantities);
                  return (
                    <details key={group.products[0].id} className="extra-order-family">
                      <summary className="extra-order-family-head">
                        <span className="extra-order-family-name">{group.family ?? 'Autres produits'}</span>
                        <span className="extra-order-family-meta">
                          {picked.chosen
                            ? `${count(picked.chosen, 'produit choisi', 'produits choisis')} · ${euroCents(picked.cents)}`
                            : count(group.products.length, 'produit', 'produits')}
                        </span>
                      </summary>
                      <ul className="extra-order-products">
                        {group.products.map((product) => (
                          <li key={product.id} className="extra-order-product">
                            <div className="extra-order-product-info">
                              <span className="extra-order-product-name">{product.label}</span>
                              {product.description && (
                                <span className="extra-order-product-desc">{product.description}</span>
                              )}
                              <span className="extra-order-product-price">{euroCents(product.unitPriceCents)}</span>
                            </div>
                            <div className="extra-order-cells">
                              {season.dates.map((date) => (
                                <label key={date.id} className="extra-order-cell">
                                  <span className="extra-order-cell-date">{shortDay(date.date)}</span>
                                  <span className="sr-only">{product.label}, quantité</span>
                                  <input
                                    className="input extra-order-qty"
                                    inputMode="numeric"
                                    autoComplete="off"
                                    placeholder="0"
                                    value={quantities[cellKey(product.id, date.id)] ?? ''}
                                    onChange={(event) => setQuantity(product.id, date.id, event.target.value)}
                                  />
                                </label>
                              ))}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  );
                })}
              </div>
            </section>

            <section className="subrequest-section">
              <h2 className="eyebrow">Précisions</h2>
              <div className="field">
                <label className="field-label" htmlFor="notes">Précisions pour l’équipe</label>
                <textarea
                  id="notes"
                  className="textarea"
                  rows="3"
                  maxLength={1000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  aria-describedby="notes-hint"
                />
                <span id="notes-hint" className="field-hint">
                  Une variété, un type, une question : l’équipe les lit avec votre commande.
                </span>
              </div>
            </section>
          </form>

          <aside className="subrequest-side">
            <div className="side-card">
              <div className="side-card-head">
                <h2 className="side-card-title">Récapitulatif</h2>
              </div>
              <div className="side-card-body">
                <div className="side-block">
                  <p className="side-block-label">Producteur</p>
                  <address className="extra-order-producer">
                    {producerLines(season.producer).map((line) => <span key={line}>{line}</span>)}
                  </address>
                </div>

                <div className="side-block">
                  <div className="split-list">
                    {season.dates.map((date) => (
                      <div key={date.id} className="split-row">
                        <span className="split-label">{deliveryDay(date.date)}</span>
                        <span className="split-value">
                          {euroCents(cellsTotal(season.products, [date], quantities).cents)}
                        </span>
                      </div>
                    ))}
                    <div className="split-row subrequest-price-row">
                      <span className="split-label">Total du contrat</span>
                      <span className="split-value">{euroCents(total)}</span>
                    </div>
                  </div>
                </div>

                <div className="side-block">
                  <p className="side-block-label">Règlement</p>
                  <div className="subrequest-method" role="group" aria-label="Moyen de règlement">
                    {Object.entries(METHODS).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={`subrequest-method-btn ${paymentMethod === value ? 'is-active' : ''}`}
                        aria-pressed={paymentMethod === value}
                        disabled={value === 'TRANSFER' && !TRANSFER_OPEN}
                        onClick={() => {
                          setPaymentMethod(value);
                          setFeedback((current) => (current === NO_METHOD ? '' : current));
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {!TRANSFER_OPEN && <p className="subrequest-method-soon">Virement bientôt disponible</p>}
                  {plan.canSplit && (
                    <select
                      className="select"
                      aria-label="Nombre de règlements"
                      value={plan.count}
                      onChange={(event) => setPaymentCount(Number(event.target.value))}
                    >
                      <option value={1}>En 1 fois</option>
                      <option value={2}>En 2 fois</option>
                    </select>
                  )}
                  {paymentNotes}
                </div>

                <div className="side-block extra-order-submit">
                  <button type="submit" form={FORM_ID} className="form-submit" disabled={sending}>
                    {sending ? 'Préparation du contrat…' : 'Relire mon contrat'}
                  </button>
                  <p className="extra-order-feedback" role="status">{feedback}</p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
