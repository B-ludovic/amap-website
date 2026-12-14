import { ArrowUpRight } from 'lucide-react';
import { spellNumber, spellNumberLower } from '../../constants/numberWords';
import { fetchPublicProducers, producerPhoto, producerPlace, producerWebsite } from '../../lib/producers';
import '../../styles/public/producers.css';

const CERTIFICATIONS = {
  ORGANIC: { label: 'Certifiée AB', className: 'badge-veggie' },
  CONVERSION: { label: 'En conversion bio', className: 'badge-veggie badge-conversion' },
};

/* Le titre s'accorde au nombre de fermes réellement publiées. Au-delà de la
   table des nombres, on retombe sur une formule qui ne compte pas. */
function buildTitle(count) {
  if (count === 1) return 'Une ferme, un nom, un visage.';
  const word = spellNumber(count);
  if (!word || count === 0) return 'Nos fermes, leurs noms, leurs visages.';
  const lower = spellNumberLower(count);
  return `${word} fermes, ${lower} noms, ${lower} visages.`;
}

function WebsiteLink({ producer }) {
  const website = producerWebsite(producer);
  if (!website) return null;
  return (
    <a href={website.href} target="_blank" rel="noopener noreferrer" className="farm-link">
      {website.label}
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  );
}

function FarmPhoto({ producer, index, className }) {
  const certification = CERTIFICATIONS[producer.certification];
  const photo = producerPhoto(producer, index);
  return (
    <div className={className}>
      {/* eslint-disable-next-line @next/next/no-img-element -- chemin ou URL libre saisi par l'admin : hôte et dimensions inconnus d'avance. */}
      <img src={photo.src} alt={photo.alt} loading="lazy" />
      {certification && (
        <span className={`${certification.className} farm-badge`}>{certification.label}</span>
      )}
    </div>
  );
}

function MainFarm({ producer }) {
  const place = producerPlace(producer);
  const crops = producer.products || [];
  const visible = crops.slice(0, 6);
  const extra = crops.length - visible.length;
  const website = producerWebsite(producer);

  return (
    <section className="farm-lead">
      <FarmPhoto producer={producer} index={0} className="farm-lead-frame" />

      <div className="farm-lead-body">
        <div className="eyebrow">Ferme partenaire principale</div>
        <h2 className="farm-lead-name">{producer.name}</h2>
        {producer.representative && (
          <p className="farm-lead-farmer">{producer.representative}</p>
        )}
        {(producer.specialty || place) && (
          <div className="farm-lead-meta">
            {[producer.specialty, place].filter(Boolean).join(' · ')}
          </div>
        )}

        {producer.description && <p className="farm-lead-text">{producer.description}</p>}

        {crops.length > 0 && (
          <div className="farm-crops">
            <div className="farm-crops-label">Productions</div>
            <div className="farm-crops-list">
              {visible.map((product) => (
                <span className="farm-crop" key={product.id || product.name}>
                  {product.name}
                </span>
              ))}
              {extra > 0 && (
                <span className="farm-crop farm-crop-more">
                  + {extra} autre{extra > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>
        )}

        {(producer.farmDetail || producer.partnerSince || website) && (
          <dl className="def-list farm-lead-specs">
            {producer.farmDetail && (
              <div className="def-row">
                <dt className="def-label">{producer.farmDetailLabel || 'Exploitation'}</dt>
                <dd className="def-value">{producer.farmDetail}</dd>
              </div>
            )}
            {producer.partnerSince && (
              <div className="def-row">
                <dt className="def-label">Partenaire depuis</dt>
                <dd className="def-value farm-lead-mono">{producer.partnerSince}</dd>
              </div>
            )}
            {website && (
              <div className="def-row">
                <dt className="def-label">En ligne</dt>
                <dd className="def-value"><WebsiteLink producer={producer} /></dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </section>
  );
}

function FarmTile({ producer, index }) {
  const eyebrow = [producer.specialty, producerPlace(producer)].filter(Boolean).join(' · ');
  return (
    <article className="farm-tile">
      <FarmPhoto producer={producer} index={index} className="farm-tile-frame" />
      <div className="farm-tile-body">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h3 className="farm-tile-name">{producer.name}</h3>
        {producer.description && <p className="farm-tile-text">{producer.description}</p>}
        <WebsiteLink producer={producer} />
      </div>
    </article>
  );
}

/* Rendu sur le serveur : les fiches partent dans le HTML. Les robots des
   moteurs génératifs n'exécutent pas le JavaScript, et la page qui répond à
   « qui fournit cette AMAP ? » leur arrivait vide. */
export default async function ProducersPage() {
  const producers = await fetchPublicProducers();
  const main = producers.find((producer) => producer.isMainPartner);
  const others = producers.filter((producer) => producer !== main);

  /* Chiffres du hero : chacun n'apparaît que si la donnée existe derrière. */
  const certified = producers.filter((p) => p.certification && p.certification !== 'NONE');
  const partnerships = producers
    .map((p) => p.partnerSince)
    .filter((year) => typeof year === 'number');

  const facts = [];
  if (producers.length > 0) {
    facts.push({
      value: String(producers.length),
      label: producers.length > 1 ? 'fermes partenaires' : 'ferme partenaire',
    });
  }
  if (certified.length > 0) {
    const share = Math.round((certified.length / producers.length) * 100);
    facts.push({ value: `${share} %`, label: 'bio ou en conversion' });
  }
  if (partnerships.length > 0) {
    facts.push({ value: String(Math.min(...partnerships)), label: 'partenaire depuis' });
  }

  return (
    <div className="producers-page">

      {/* Hero */}
      <section className="farms-hero">
        <div className="eyebrow">Les fermes partenaires</div>
        <div className="farms-hero-grid">
          <div>
            <h1 className="farms-title">{buildTitle(producers.length)}</h1>
            <p className="farms-lede">
              Nous n&apos;achetons pas à des grossistes. Chaque légume du panier vient de
              l&apos;une de ces exploitations, toutes visitées par des adhérents, et arrive
              au point de retrait de Clamart sans passer par un entrepôt.
            </p>
          </div>

          {facts.length > 0 && (
            <dl className="facts-row">
              {facts.map((fact) => (
                <div className="fact" key={fact.label}>
                  <dt className="fact-value">{fact.value}</dt>
                  <dd className="fact-label">{fact.label}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      {main && <MainFarm producer={main} />}

      {/* L'engagement */}
      <section className="band-sand">
        <div className="farms-pledge">
          <div className="eyebrow">L&apos;engagement</div>
          <p className="farms-pledge-text">
            Ici, l&apos;engagement est réciproque : d&apos;un côté, les adhérents financent
            la saison en amont ; de l&apos;autre, les producteurs s&apos;engagent sur les
            récoltes et sur une agriculture garantie sans intrant de synthèse. Une fois par
            an, tout le monde se retrouve en assemblée pour discuter des prix ensemble, les
            producteurs assis autour de la table.
          </p>
        </div>
      </section>

      {producers.length === 0 ? (
        <section className="farms-empty">
          <div className="farms-empty-card">
            <h2 className="farms-empty-title">Aucune ferme publiée pour l&apos;instant.</h2>
            <p className="farms-empty-text">
              Les fiches des exploitations partenaires seront mises en ligne prochainement.
            </p>
          </div>
        </section>
      ) : others.length > 0 && (
        <section className="farm-tiles-section">
          <h2 className="farm-tiles-title">
            {main ? 'Les autres fermes partenaires' : 'Les fermes partenaires'}
          </h2>
          <div className="farm-tiles">
            {others.map((producer, index) => (
              <FarmTile key={producer.id} producer={producer} index={index + (main ? 1 : 0)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
