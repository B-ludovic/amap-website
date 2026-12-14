import Link from 'next/link';
import Image from 'next/image';
import { fetchPublicProducers, producerPhoto, producerPlace } from '../lib/producers';
import { spellNumber } from '../constants/numberWords';
import '../styles/public/home.css';

export const metadata = {
  /* Absolu : le gabarit du layout racine ajouterait une seconde fois le nom de
     l'association à un titre qui le porte déjà. */
  title: { absolute: "Aux P'tits Pois - AMAP à Clamart (92140)" },
  description: "AMAP à Clamart, Hauts-de-Seine : chaque mercredi de 18h15 à 19h15, un panier de légumes bio et de saison remis en direct par le producteur, sans grossiste. Tarif solidaire avec le Secours Catholique.",
  openGraph: {
    title: "Aux P'tits Pois - AMAP à Clamart (92140)",
    description: "Un panier de légumes bio et de saison chaque mercredi à Clamart. AMAP solidaire, en vente directe du producteur.",
  },
};

const MAPS_URL = 'https://maps.google.com/?q=340+Avenue+du+Général+de+Gaulle,+92140+Clamart';
const SECOURS_CATHOLIQUE_URL = 'https://www.secours-catholique.org';

/* Repli utilisé quand l'API ne répond pas : les valeurs de la maquette. */
const FALLBACK_BASKET = {
  title: 'Semaine 33 · 2026',
  items: ['Tomates', 'Courgettes', 'Basilic'],
  extra: 4,
};

async function fetchCurrentBasket() {
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api'}/weekly-baskets/current`,
      { next: { revalidate: 3600 } }
    );
    if (!res.ok) return null;
    const json = await res.json();
    return json.data || null;
  } catch {
    return null;
  }
}

function basketPreview(basket) {
  if (!basket) return FALLBACK_BASKET;
  const names = (basket.items || [])
    .map(item => item.product?.name || item.customProductName)
    .filter(Boolean);
  return {
    title: `Semaine ${basket.weekNumber} · ${basket.year}`,
    items: names.slice(0, 3),
    extra: Math.max(names.length - 3, 0),
  };
}

/* Le compte est écrit en lettres tant que la table des nombres le permet. */
function farmsLede(count) {
  if (count === 1) {
    return "Une ferme cultive le contenu de votre panier et vous le remet en direct. Ni grossiste, ni centrale d'achat entre le producteur et le point de retrait.";
  }
  const word = spellNumber(count) || count;
  return `${word} exploitations cultivent le contenu de votre panier et vous le remettent en direct. Ni grossiste, ni centrale d'achat entre le producteur et le point de retrait.`;
}

export default async function HomePage() {
  const [basket, producers] = await Promise.all([
    fetchCurrentBasket().then(basketPreview),
    fetchPublicProducers(),
  ]);
  const farms = producers.slice(0, 3);

  return (
    <div className="landing">

      {/* Hero */}
      <section className="hero" id="accueil">
        <div className="container hero-grid">
          <div className="hero-copy">
            <h1 className="hero-title">Du champ à votre panier, sans détour.</h1>

            <p className="hero-lede">
              Une AMAP, c&apos;est un contrat direct avec des producteurs proches de chez vous :
              vous réservez leur récolte, ils vous la remettent chaque mercredi à Clamart.
              <br />
              Des produits frais, bio et de saison, en circuit court.
            </p>

            <div className="hero-actions">
              <Link href="/auth/register" className="btn btn-primary btn-lg">
                Rejoindre l&apos;AMAP
              </Link>
              <Link href="#comment-ca-marche" className="btn btn-secondary btn-lg">
                Comment ça marche
              </Link>
            </div>

            <dl className="hero-stats">
              <div className="hero-stat">
                <dt className="hero-stat-value">0</dt>
                <dd className="hero-stat-label">intermédiaire de la ferme au panier</dd>
              </div>
              <div className="hero-stat">
                <dt className="hero-stat-value">Producteurs</dt>
                <dd className="hero-stat-label">bio</dd>
              </div>
              <div className="hero-stat">
                <dt className="hero-stat-value">Solidaire</dt>
                <dd className="hero-stat-label">en partenariat avec le Secours Catholique</dd>
              </div>
            </dl>
          </div>

          <div className="hero-visual">
            <div className="hero-frame">
              <Image
                src="/images/panier-hero.webp"
                alt="Panier de légumes de saison"
                width={1078}
                height={1076}
                preload
                className="hero-photo"
              />
            </div>

            <Link href="/panier-semaine" className="basket-card">
              <div className="eyebrow">Panier de la semaine</div>
              <div className="basket-card-title">{basket.title}</div>
              <div className="basket-card-tags">
                {basket.items.map(name => (
                  <span className="basket-tag" key={name}>{name}</span>
                ))}
                {basket.extra > 0 && (
                  <span className="basket-tag">+{basket.extra} autre{basket.extra > 1 ? 's' : ''}</span>
                )}
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* Le cycle */}
      <section className="band-sand" id="comment-ca-marche">
        <div className="container cycle">
          <div className="cycle-head">
            <div>
              <div className="eyebrow">Le cycle · comment ça marche</div>
              <h2 className="section-display">Une AMAP, comment ça marche ?</h2>
              <p className="farms-lede">
                AMAP signifie « Association pour le Maintien d&apos;une Agriculture
                Paysanne ». Vous partagez la récolte d&apos;une ferme locale semaine après
                semaine, et le producteur est assuré de vendre à un juste prix.
              </p>
            </div>
            <Link href="/nos-abonnements" className="link-underline">Voir les abonnements</Link>
          </div>

          <ol className="steps">
            <li className="step">
              <div className="step-rule">
                <span className="step-number">01</span>
                <span className="step-line" aria-hidden="true" />
              </div>
              <h3 className="step-title">Je choisis mon panier</h3>
              <p className="step-text">
                Petit panier de 2 à 4 kg, ou grand panier de 6 à 8 kg selon la taille de
                mon foyer.
              </p>
            </li>
            <li className="step">
              <div className="step-rule">
                <span className="step-number">02</span>
                <span className="step-line" aria-hidden="true" />
              </div>
              <h3 className="step-title">Je m&apos;engage à l&apos;année</h3>
              <p className="step-text">
                Un contrat de 49 semaines, réglé en une ou plusieurs fois. Le prix ne bouge
                pas.
              </p>
            </li>
            <li className="step">
              <div className="step-rule">
                <span className="step-number">03</span>
                <span className="step-line" aria-hidden="true" />
              </div>
              <h3 className="step-title">Je retire mon panier</h3>
              <p className="step-text">
                Chaque mercredi de 18h15 à 19h15, je remplis mon panier des produits de la
                récolte : c&apos;est elle qui décide du contenu.
              </p>
            </li>
          </ol>
        </div>
      </section>

      {/* Notre particularité */}
      <section className="band-forest">
        <div className="container meeting">
          <div>
            <div className="eyebrow eyebrow-on-forest">Notre particularité</div>
            <h2 className="section-display meeting-title">
              Une AMAP solidaire, pour celles et ceux qui en ont besoin.
            </h2>
            <p className="meeting-value">
              En partenariat avec le Secours Catholique, une partie de la distribution est
              réservée à celles et ceux qui en ont besoin. Ces adhérents règlent une part
              allégée du prix ; le reste est pris en charge par le Secours Catholique.
            </p>
          </div>

          <a
            className="partner-slot"
            href={SECOURS_CATHOLIQUE_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {/* Décoratif : le nom écrit à côté nomme déjà le lien. */}
            <Image
              src="/images/logo-sc.png"
              alt=""
              width={200}
              height={207}
              className="partner-slot-logo"
            />
            <span className="partner-slot-body">
              <span className="eyebrow eyebrow-on-forest">Notre partenaire</span>
              <span className="partner-slot-name">Secours Catholique – Caritas France</span>
              <span className="map-slot-hint">secours-catholique.org</span>
            </span>
          </a>
        </div>
      </section>

      {/* Les fermes — la section se tait plutôt que d'annoncer des partenaires
          que l'API n'a pas confirmés. */}
      {farms.length > 0 && (
      <section className="farms" id="producteurs">
        <div className="container">
          <div className="farms-head">
            <div className="eyebrow">Les fermes partenaires</div>
            <h2 className="section-display">On sait qui cultive, et où.</h2>
            <p className="farms-lede">{farmsLede(producers.length)}</p>
            <Link href="/nos-producteurs" className="link-underline">
              Découvrir les producteurs
            </Link>
          </div>

          <div
            className="farms-grid"
            style={{ '--farms-columns': Math.min(farms.length, 3) }}
          >
            {farms.map((producer, index) => {
              const photo = producerPhoto(producer, index);
              const place = producerPlace(producer);
              const eyebrow = [producer.specialty, place].filter(Boolean).join(' · ');

              return (
                <article className="farm-card" key={producer.id}>
                  <div className="farm-photo">
                    {/* eslint-disable-next-line @next/next/no-img-element -- chemin ou URL libre saisi par l'admin : hôte et dimensions inconnus d'avance. */}
                    <img src={photo.src} alt={photo.alt} loading="lazy" />
                  </div>
                  <div className="farm-body">
                    {eyebrow && <div className="eyebrow">{eyebrow}</div>}
                    <h3 className="farm-name">{producer.name}</h3>
                    {producer.description && (
                      <p className="farm-text">{producer.description}</p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
      )}

      {/* Point de rendez-vous */}
      <section className="band-forest">
        <div className="container meeting">
          <div>
            <div className="eyebrow eyebrow-on-forest">Le point de rendez-vous</div>
            <h2 className="section-display meeting-title">Mercredi, 18h15. On vous attend.</h2>

            <p className="meeting-value">
              Paroisse Saint-François-de-Sales<br />
              <a href={MAPS_URL} target="_blank" rel="noopener noreferrer">
                340 avenue du Général de Gaulle, Clamart
              </a>
            </p>
            <p className="meeting-value">
              Venez avec votre cabas et vos sacs. Les légumes sont remis en main propre, et
              deux adhérents assurent la permanence.
            </p>

            <div className="meeting-actions">
              <Link href="/panier-semaine" className="btn btn-ghost-forest">
                Voir le panier de la semaine
              </Link>
            </div>
          </div>

          <a
            className="map-slot"
            href={MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {/* Décorative : le lien est déjà nommé par les trois libellés qui
                suivent, un alt descriptif ne ferait que rallonger son énoncé. */}
            <Image
              src="/images/eglise-clamart.webp"
              alt=""
              fill
              sizes="(max-width: 900px) 100vw, 460px"
              className="map-slot-photo"
            />
            <span className="eyebrow eyebrow-on-forest">Plan d&apos;accès</span>
            <span className="map-slot-text">
              340 avenue du Général de Gaulle, Clamart
            </span>
            <span className="map-slot-hint">Ouvrir dans Google Maps</span>
          </a>
        </div>
      </section>

      {/* Intéressé.e ? */}
      <section className="join">
        <div className="container">
          <div className="join-card">
            <div>
              <h2 className="join-title">Intéressé.e ?</h2>
              <p className="join-text">
                Venez nous rencontrer un mercredi à l&apos;AMAP ou remplissez la demande
                d&apos;adhésion en ligne. Nous vous recontactons pour tout vous expliquer sur
                les abonnements et le contrat. Aucune somme n&apos;est engagée avant cet échange.
              </p>
            </div>
            <div className="hero-actions">
              <Link href="/demande-abonnement" className="btn btn-primary btn-lg">
                Faire ma demande d&apos;adhésion
              </Link>
              <Link href="/contact" className="btn btn-secondary btn-lg">
                Poser une question
              </Link>
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}
