'use client';

import { useState } from 'react';
import api from '../../lib/api';
import AdminModal from './AdminModal';
import { centsToField, parseEuros } from '../../lib/extraContractSeasons';

// Ajout sans produit ; modification d'un produit existant, prix compris.
export default function ExtraSeasonProductModal({ season, product, families, onClose }) {
  const initial = {
    family: product?.family ?? '',
    label: product?.label ?? '',
    description: product?.description ?? '',
    price: product ? centsToField(product.unitPriceCents) : '',
  };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const unitPriceCents = parseEuros(form.price);
  const isDirty = Object.keys(initial).some((key) => form[key] !== initial[key]);

  const setField = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (unitPriceCents === null) {
      setError('Prix : un montant en euros, au centime près (ex : 3,50)');
      return;
    }
    setBusy(true);
    const data = { family: form.family, label: form.label, description: form.description, unitPriceCents };
    try {
      const response = product
        ? await api.extraContractSeasons.updateProduct(season.id, product.id, data)
        : await api.extraContractSeasons.addProduct(season.id, data);
      onClose(true, response.message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AdminModal
      title={product ? `Modifier « ${product.label} »` : 'Ajouter un produit'}
      onClose={() => onClose(false)}
      isDirty={isDirty}
    >
      <form onSubmit={submit}>
        <div className="admin-form">
          <div className="admin-form-field">
            <label htmlFor="product-family" className="admin-field-label">Famille</label>
            <input
              id="product-family"
              type="text"
              className="admin-input"
              list="product-families"
              maxLength={120}
              value={form.family}
              onChange={setField('family')}
              aria-describedby="product-family-hint"
            />
            <datalist id="product-families">
              {families.map((family) => <option key={family} value={family} />)}
            </datalist>
            <p id="product-family-hint" className="admin-field-hint">
              Les produits d&apos;une même famille s&apos;affichent ensemble. Laisser vide si le produit n&apos;en a pas.
            </p>
          </div>

          <div className="admin-form-field">
            <label htmlFor="product-label" className="admin-field-label">Libellé *</label>
            <input
              id="product-label"
              type="text"
              className="admin-input"
              maxLength={200}
              value={form.label}
              onChange={setField('label')}
            />
          </div>

          <div className="admin-form-field">
            <label htmlFor="product-description" className="admin-field-label">Descriptif</label>
            <textarea
              id="product-description"
              className="admin-textarea"
              rows={2}
              maxLength={1000}
              value={form.description}
              onChange={setField('description')}
            />
          </div>

          <div className="admin-form-field">
            <label htmlFor="product-price" className="admin-field-label">Prix unitaire TTC, en euros *</label>
            <input
              id="product-price"
              type="text"
              inputMode="decimal"
              className="admin-input admin-input-mono"
              placeholder="Ex : 3,50"
              value={form.price}
              onChange={setField('price')}
              aria-describedby={product?.ordered ? 'product-price-hint' : undefined}
            />
            {product?.ordered && (
              <p id="product-price-hint" className="admin-field-hint">
                Ce produit est déjà commandé : un nouveau prix vaut pour les commandes envoyées à
                partir de maintenant, celles déjà envoyées gardent le leur.
              </p>
            )}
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
            {busy ? 'Enregistrement…' : product ? 'Enregistrer' : 'Ajouter'}
          </button>
          <button type="button" className="admin-btn-ghost" onClick={() => onClose(false)} disabled={busy}>
            Annuler
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
