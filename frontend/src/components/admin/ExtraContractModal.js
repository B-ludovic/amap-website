'use client';

import { useEffect, useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';
import { LOCK_HINTS, proposeSlug } from '../../lib/extraContractAdmin';

/* Création sans contrat : l'adresse se propose depuis le nom tant que l'équipe
   ne l'a pas retouchée. Modification : l'adresse ne change plus, et ce que les
   commandes ont figé reste visible, grisé, avec sa raison. */
export default function ExtraContractModal({ contract, onClose }) {
  const locks = contract?.locks ?? {};
  const [form, setForm] = useState({
    label: contract?.label ?? '',
    productLabel: contract?.productLabel ?? '',
    slug: contract?.slug ?? '',
    numberPrefix: contract?.numberPrefix ?? '',
    producerId: contract?.producerId ?? '',
  });
  const [slugTouched, setSlugTouched] = useState(false);
  const [producers, setProducers] = useState([]);
  const [isDirty, setIsDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    api.admin.producers.getAll()
      .then((response) => {
        if (current) setProducers(response.data);
      })
      .catch((err) => {
        if (current) setError(err.message);
      });
    return () => { current = false; };
  }, []);

  const setField = (key) => (event) => {
    const value = event.target.value;
    setForm((previous) => ({
      ...previous,
      [key]: value,
      ...(key === 'label' && !contract && !slugTouched && { slug: proposeSlug(value) }),
    }));
    if (key === 'slug') setSlugTouched(true);
    setIsDirty(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const { slug, producerId, ...fields } = form;
    const data = { ...fields, ...(producerId && { producerId }) };
    try {
      const response = contract
        ? await api.extraContracts.updateContract(contract.slug, data)
        : await api.extraContracts.createContract({ ...data, slug });
      onClose(true, response.message, response.data);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal
      title={contract ? `Modifier « ${contract.label} »` : 'Nouveau contrat'}
      onClose={() => onClose(false)}
      isDirty={isDirty}
    >
      <form onSubmit={submit}>
        <div className="admin-form">
          <div className="admin-form-field">
            <label htmlFor="contract-label" className="admin-field-label">Nom *</label>
            <input
              id="contract-label"
              type="text"
              className="admin-input"
              placeholder="Ex : Contrat pommes"
              maxLength={80}
              value={form.label}
              onChange={setField('label')}
              aria-describedby="contract-label-hint"
            />
            <p id="contract-label-hint" className="admin-field-hint">
              Le nom montré aux adhérents et dans les courriels.
            </p>
          </div>

          <div className="admin-form-field">
            <label htmlFor="contract-products" className="admin-field-label">Type de produits *</label>
            <input
              id="contract-products"
              type="text"
              className="admin-input"
              placeholder="Ex : pommes, produits laitiers"
              maxLength={80}
              value={form.productLabel}
              onChange={setField('productLabel')}
              disabled={locks.productLabel}
              aria-describedby="contract-products-hint"
            />
            <p id="contract-products-hint" className="admin-field-hint">
              {locks.productLabel
                ? LOCK_HINTS.productLabel
                : 'Au pluriel : le contrat imprimé écrit « La distribution des … se déroulera ».'}
            </p>
          </div>

          {!contract && (
            <div className="admin-form-field">
              <label htmlFor="contract-slug" className="admin-field-label">Lien de la page *</label>
              <input
                id="contract-slug"
                type="text"
                className="admin-input"
                maxLength={40}
                value={form.slug}
                onChange={setField('slug')}
                aria-describedby="contract-slug-hint"
              />
              <p id="contract-slug-hint" className="admin-field-hint">
                Lettres sans accent, chiffres et tirets. Il ne changera plus une fois le contrat créé.
              </p>
            </div>
          )}

          <div className="admin-form-row">
            <div className="admin-form-field">
              <label htmlFor="contract-prefix" className="admin-field-label">Préfixe des numéros *</label>
              <input
                id="contract-prefix"
                type="text"
                className="admin-input"
                placeholder="Ex : POM"
                maxLength={3}
                value={form.numberPrefix}
                onChange={setField('numberPrefix')}
                disabled={locks.numberPrefix}
                aria-describedby="contract-prefix-hint"
              />
              <p id="contract-prefix-hint" className="admin-field-hint">
                {locks.numberPrefix ? LOCK_HINTS.numberPrefix : '3 lettres : POM-2027-001.'}
              </p>
            </div>
            <div className="admin-form-field">
              <label htmlFor="contract-producer" className="admin-field-label">Ferme</label>
              <select
                id="contract-producer"
                className="admin-select-full"
                value={form.producerId}
                onChange={setField('producerId')}
                disabled={locks.producer}
                aria-describedby="contract-producer-hint"
              >
                <option value="">{contract?.producerId ? 'Choisir une ferme' : 'Plus tard'}</option>
                {producers.map((producer) => (
                  <option key={producer.id} value={producer.id}>{producer.name}</option>
                ))}
              </select>
              <p id="contract-producer-hint" className="admin-field-hint">
                {locks.producer
                  ? LOCK_HINTS.producer
                  : 'Exigée pour créer une saison. Une ferme absente se crée dans l’écran Producteurs.'}
              </p>
            </div>
          </div>

          {error && (
            <div className="form-alert">
              <span className="form-alert-dot" />
              <span className="form-alert-text">{error}</span>
            </div>
          )}
        </div>

        <div className="admin-modal-actions">
          <button type="submit" className="admin-btn-primary" disabled={busy}>
            {busy ? 'Enregistrement…' : contract ? 'Enregistrer' : 'Créer le contrat, éteint'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => onClose(false)} disabled={busy}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
