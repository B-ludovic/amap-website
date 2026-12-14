'use client';

import { useState } from 'react';
import api from '../../lib/api';
import { useModal } from '../../contexts/ModalContext';
import AdminModal from './AdminModal';
import ExtraOrderCancelModal from './ExtraOrderCancelModal';
import ExtraOrderReopenModal from './ExtraOrderReopenModal';
import ExtraPaymentCorrectionModal from './ExtraPaymentCorrectionModal';
import { dayMonthYear, phone, time } from '../../lib/format';
import { deliveryDay, euroCents, orderStatusLine } from '../../lib/extraContractSeasons';
import {
  firstDeliveryDay,
  inSecondPaymentWindow,
  linesByDate,
  nextPaymentState,
  paymentLine,
  paymentState,
  paymentTerms,
  secondPaymentHint,
  secondPaymentWindow,
} from '../../lib/extraContractOrder';

const DECISIONS = {
  accept: {
    title: 'Accepter cette commande ?',
    message: 'Elle reçoit son numéro et devient le contrat de l’adhérent, qui le reçoit par email. Elle ne se modifie plus ensuite.',
    call: api.extraContractSeasons.acceptOrder,
  },
  reject: {
    title: 'Refuser cette commande ?',
    message: 'L’adhérent est prévenu par email, sans motif : il pourra en renvoyer une tant que la saison est ouverte.',
    call: api.extraContractSeasons.rejectOrder,
  },
};

/* onClose(rafraîchir, message) : la liste se relit après une décision, réussie ou refusée.
   onChanged() la relit sans fermer : l'équipe pointe les règlements à la suite. */
export default function ExtraOrderModal({ season, order, onClose, onChanged }) {
  const { showConfirm, showError, showSuccess } = useModal();
  const [notes, setNotes] = useState(order.adminNotes ?? '');
  const [secondDate, setSecondDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [correction, setCorrection] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [reopening, setReopening] = useState(false);

  // Seule une commande d'avant la signature attend encore l'équipe.
  const pending = order.status === 'PENDING';
  const signed = ['ACCEPTED', 'CANCELLED'].includes(order.status);
  // En 2 fois, l'équipe fixe la date du 2e règlement en acceptant.
  const firstDay = pending && order.paymentCount === 2 ? firstDeliveryDay(order) : '';
  const paymentWindow = firstDay ? secondPaymentWindow(firstDay) : null;
  const secondDateReady = !paymentWindow || inSecondPaymentWindow(firstDay, secondDate);
  const { user } = order;

  const decide = (key) => showConfirm(DECISIONS[key].title, DECISIONS[key].message, async () => {
    setBusy(true);
    try {
      const response = await DECISIONS[key].call(season.id, order.id, notes, paymentWindow ? secondDate : undefined);
      onClose(true, response.message);
    } catch (error) {
      showError('Erreur', error.message);
      onClose(true);
    }
  });

  const avancer = async (payment, status) => {
    setBusy(true);
    try {
      await api.extraContractSeasons.updateOrderPayment(season.id, order.id, payment.id, { status });
    } catch (error) {
      showError('Erreur', error.message);
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <>
      <AdminModal
        title={`${user.firstName} ${user.lastName}${order.number ? ` · ${order.number}` : ''}`}
        width="720px"
        onClose={() => onClose(false)}
        isDirty={pending && (notes !== (order.adminNotes ?? '') || secondDate !== '')}
      >
        {order.pastDelivery && (
          <div className="form-alert admin-order-alert">
            <span className="form-alert-dot" />
            <span className="form-alert-text">
              Une livraison de cette commande est passée : elle ne peut plus être acceptée. Refusez-la,
              l’adhérent pourra en renvoyer une.
            </span>
          </div>
        )}

        <div className="admin-facts">
          <div>
            <span className="admin-field-label">Contact</span>
            <div className="admin-fact-value admin-fact-value-mono admin-order-contact">
              {user.email}
              <br />
              {phone(user.phone)}
            </div>
          </div>
          <div>
            <span className="admin-field-label">Envoyée le</span>
            <div className="admin-fact-value">{dayMonthYear(order.createdAt)}</div>
          </div>
          <div>
            <span className="admin-field-label">Total</span>
            <div className="admin-fact-value">{euroCents(order.totalCents)}</div>
          </div>
          <div>
            <span className="admin-field-label">Règlement</span>
            <div className="admin-fact-value">
              {paymentTerms(order, season.chequePayee)}
            </div>
          </div>
          <div>
            <span className="admin-field-label">Statut</span>
            <div className="admin-fact-value">{orderStatusLine(order)}</div>
          </div>
          {order.signedAt && (
            <div>
              <span className="admin-field-label">Signé le</span>
              <div className="admin-fact-value">{dayMonthYear(order.signedAt)} à {time(order.signedAt)}</div>
            </div>
          )}
          {order.solidarity && (
            <div>
              <span className="admin-field-label">Contrat légumes</span>
              <div className="admin-fact-value">Au tarif solidaire : l’équipe fait le point avec cette personne.</div>
            </div>
          )}
        </div>

        {order.status === 'CANCELLED' && (
          <p className="admin-order-pending">
            Contrat annulé : ses règlements attendus sont annulés ; ceux en main, remis ou reçus se règlent à la main.
          </p>
        )}

        {order.status === 'REOPENED' && (
          <p className="admin-order-pending">
            Contrat renvoyé en correction : l’adhérent le modifie et le signe à nouveau ; ses règlements naîtront à sa signature.
          </p>
        )}

        {order.notes && (
          <div className="admin-order-block">
            <span className="admin-field-label">Précisions de l’adhérent</span>
            <p className="admin-quote admin-order-notes">{order.notes}</p>
          </div>
        )}

        <div className="admin-order-block">
          <span className="admin-field-label">Détail par livraison</span>
          {linesByDate(order.lines).map((delivery) => (
            <div key={delivery.date} className="admin-order-delivery">
              <h3 className="admin-mono-label admin-order-delivery-title">
                <span>{deliveryDay(delivery.date)}</span>
                <span>{euroCents(delivery.totalCents)}</span>
              </h3>
              <ul className="admin-order-lines">
                {delivery.lines.map((line) => (
                  <li key={line.productId} className="admin-order-line">
                    <span className="admin-order-line-label">
                      {line.family && <span className="admin-cell-muted">{line.family} · </span>}
                      {line.label}
                    </span>
                    <span className="admin-cell-muted admin-order-line-qty">
                      {line.quantity} × {euroCents(line.unitPriceCents)}
                    </span>
                    <span className="admin-season-price">{euroCents(line.quantity * line.unitPriceCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {signed && order.payments.length > 0 && (
          <div className="admin-order-block">
            <span className="admin-field-label">Règlements</span>
            <div className="admin-cheques-list">
              {order.payments.map((payment, index) => {
                const state = paymentState(order.paymentMethod, payment.status);
                const next = nextPaymentState(order.paymentMethod, payment.status);
                return (
                  <article key={payment.id} className="admin-cheques-row">
                    <span className="admin-cheques-row-rank">{index + 1}</span>
                    <span className="admin-cheques-row-amount">{euroCents(payment.amountCents)}</span>
                    <span className="admin-cheques-row-date">{paymentLine(order.paymentMethod, payment)}</span>
                    <span className={`admin-badge ${state.tone}`}>{state.label}</span>
                    <span className="admin-cheques-row-actions">
                      {next && (
                        <button
                          type="button"
                          className="admin-btn-link"
                          onClick={() => avancer(payment, next.value)}
                          disabled={busy}
                        >
                          {next.label}
                        </button>
                      )}
                      <button
                        type="button"
                        className="admin-btn-link"
                        onClick={() => setCorrection(payment)}
                        disabled={busy}
                      >
                        Corriger
                      </button>
                    </span>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {pending ? (
          <>
            <p className="admin-order-pending">
              Commande envoyée avant la signature en ligne : elle attend votre décision.
            </p>
            <div className="admin-order-block">
              <label htmlFor="admin-order-notes" className="admin-field-label">Note interne</label>
              <textarea
                id="admin-order-notes"
                className="admin-textarea"
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                aria-describedby="admin-order-notes-hint"
              />
              <p id="admin-order-notes-hint" className="admin-field-hint">
                Absente des emails et de l&apos;export de l&apos;adhérent, mais communicable s&apos;il
                exerce son droit d&apos;accès : restez factuel.
              </p>
            </div>

            {paymentWindow && (
              <div className="admin-order-block">
                <label htmlFor="admin-order-second-payment" className="admin-field-label">Date du 2e règlement *</label>
                <input
                  id="admin-order-second-payment"
                  type="date"
                  className="admin-input admin-input-mono"
                  min={paymentWindow.from}
                  max={paymentWindow.to}
                  value={secondDate}
                  onChange={(event) => setSecondDate(event.target.value)}
                  aria-describedby="admin-order-second-payment-hint"
                  required
                />
                <p id="admin-order-second-payment-hint" className="admin-field-hint">{secondPaymentHint(firstDay)}</p>
              </div>
            )}

            <div className="admin-modal-actions">
              <button
                type="button"
                className="admin-btn-primary"
                onClick={() => decide('accept')}
                disabled={busy || order.pastDelivery || !secondDateReady}
              >
                Accepter
              </button>
              <span className="admin-modal-actions-end">
                <button type="button" className="admin-btn-danger" onClick={() => decide('reject')} disabled={busy}>
                  Refuser
                </button>
              </span>
            </div>
          </>
        ) : (
          order.adminNotes && (
            <div className="admin-order-block">
              <span className="admin-field-label">Note interne</span>
              <p className="admin-order-notes">{order.adminNotes}</p>
            </div>
          )
        )}

        {['ACCEPTED', 'REOPENED'].includes(order.status) && (
          <div className="admin-modal-actions">
            {order.status === 'ACCEPTED' && (
              <>
                <button
                  type="button"
                  className="admin-btn-ghost"
                  onClick={() => api.extraContractSeasons.downloadOrderContract(season.id, order)
                    .catch((error) => showError('Erreur', error.message))}
                >
                  Télécharger le contrat
                </button>
                <button type="button" className="admin-btn-ghost" onClick={() => setReopening(true)} disabled={busy}>
                  Renvoyer en correction
                </button>
              </>
            )}
            <span className="admin-modal-actions-end">
              <button type="button" className="admin-btn-danger" onClick={() => setCancelling(true)} disabled={busy}>
                Annuler le contrat
              </button>
            </span>
          </div>
        )}
      </AdminModal>

      {cancelling && (
        <ExtraOrderCancelModal
          seasonId={season.id}
          order={order}
          onClose={() => setCancelling(false)}
          onCancelled={(message) => {
            setCancelling(false);
            showSuccess('Contrat annulé', message);
            onChanged();
          }}
        />
      )}

      {reopening && (
        <ExtraOrderReopenModal
          seasonId={season.id}
          order={order}
          onClose={() => setReopening(false)}
          onReopened={(message) => {
            setReopening(false);
            showSuccess('Contrat renvoyé en correction', message);
            onChanged();
          }}
        />
      )}

      {correction && (
        <ExtraPaymentCorrectionModal
          seasonId={season.id}
          order={order}
          payment={correction}
          onClose={() => setCorrection(null)}
          onCorrected={() => {
            setCorrection(null);
            showSuccess('Correction enregistrée', 'Le journal en garde la trace.');
            onChanged();
          }}
        />
      )}
    </>
  );
}
