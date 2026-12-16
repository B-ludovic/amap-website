'use client';

import { useEffect, useState } from 'react';
import api from '../../../lib/api';
import { CONTACT_EMAIL } from '../../../constants/association';

const CERTIFICATION = { NONE: '—', ORGANIC: 'Certifiée AB', CONVERSION: 'En conversion bio' };

export default function ProducerFarmPage() {
  const [farm, setFarm] = useState(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    api.producerSpace.getFarm()
      .then((response) => setFarm(response.data.producer))
      .catch((error) => setLoadError(error.message));
  }, []);

  if (loadError) {
    return (
      <div className="notice-band">
        <span className="notice-band-dot" aria-hidden="true" />
        <p className="notice-band-text">{loadError}</p>
      </div>
    );
  }

  if (!farm) {
    return <p className="pspace-loading">Chargement…</p>;
  }

  return (
    <>
      <header className="pspace-head">
        <div className="eyebrow">Espace producteur</div>
        <h1 className="pspace-title">{farm.name}</h1>
        <p className="pspace-lede">
          L&apos;AMAP tient cette fiche à jour sur la page Nos producteurs. Une correction ? Écrivez
          à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </header>

      <section className="pspace-card" aria-labelledby="pspace-presentation-title">
        <h2 id="pspace-presentation-title" className="pspace-card-title">Présentation</h2>
        <p className="pspace-card-text">{farm.description || '—'}</p>
        <dl className="pspace-facts">
          <div><dt>Spécialité</dt><dd>{farm.specialty || '—'}</dd></div>
          <div><dt>{farm.farmDetailLabel || 'Exploitation'}</dt><dd>{farm.farmDetail || '—'}</dd></div>
          {!farm.image && <div><dt>Photo</dt><dd>Aucune</dd></div>}
        </dl>
        {farm.image && (
          // eslint-disable-next-line @next/next/no-img-element -- adresse saisie par l'admin : hôte et dimensions inconnus d'avance.
          <img src={farm.image} alt={`Photo de ${farm.name}`} className="pspace-photo" />
        )}
      </section>

      <section className="pspace-card" aria-labelledby="pspace-amap-title">
        <h2 id="pspace-amap-title" className="pspace-card-title">Repères</h2>
        <dl className="pspace-facts">
          <div><dt>Commune</dt><dd>{farm.city ? `${farm.city}${farm.postalCode ? ` (${farm.postalCode})` : ''}` : '—'}</dd></div>
          <div><dt>Distance au point de retrait</dt><dd>{farm.distanceKm != null ? `${farm.distanceKm} km` : '—'}</dd></div>
          <div><dt>Certification</dt><dd>{CERTIFICATION[farm.certification] ?? '—'}</dd></div>
          <div><dt>Partenaire depuis</dt><dd>{farm.partnerSince ?? '—'}</dd></div>
          <div><dt>Sur le site</dt><dd>{farm.isActive ? 'Visible' : 'Masquée'}</dd></div>
          <div><dt>Téléphone</dt><dd>{farm.phone || '—'}</dd></div>
        </dl>
        <p className="pspace-card-note">Le téléphone n&apos;est jamais publié : seule l&apos;AMAP le voit.</p>
      </section>
    </>
  );
}
