/* Côté adhérent, une page de commande sert tous les contrats : son adresse vient
   de l'URL, son nom de la liste de l'adhérent, et l'ancienne adresse de
   l'épicerie y mène. La carte de /compte ne compte plus deux contrats. */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import nextConfig from '../../next.config.mjs';

const chemin = (relatif) => fileURLToPath(new URL(`../../${relatif}`, import.meta.url));
const lire = (relatif) => readFileSync(chemin(relatif), 'utf8').replace(/\s+/g, ' ');
const page = lire('src/app/compte/contrats/[slug]/page.js');

describe('Page de commande d\'un contrat', () => {
  it('lit son adresse dans l\'URL, et lit puis commande sur elle', () => {
    expect(page).toContain('const { slug } = useParams();');
    expect(page).toContain('api.extraContracts.getOpenSeason(slug)');
    expect(page).toContain('api.extraContracts.createOrder(slug, {');
  });

  it('porte le nom du contrat en sur-titre et en sujet du courriel, sans épicerie écrite en dur', () => {
    expect(page.match(/eyebrow=\{contractLabel\}/g)).toHaveLength(7);
    expect(page).toContain('<p className="eyebrow">{contractLabel} · {season.producer.name}</p>');
    expect(page).toContain('const mailto = mailtoFor(contractLabel);');
    expect(page).not.toMatch(/épicerie/i);
  });

  it('saison fermée : une phrase qui vaut pour tout contrat', () => {
    expect(page).toContain('Ce contrat n’est pas ouvert aux commandes pour l’instant.');
  });

  it('adresse inconnue ou contrat éteint : introuvable, pas « réessayez »', () => {
    expect(page).toContain("error.status === 404 ? 'MISSING' : 'READ'");
    expect(page).toContain(
      '<Panel eyebrow="Contrat" title="Contrat introuvable."> <p className="subrequest-lede">Ce contrat n’existe pas ou n’est plus proposé aux adhérents.</p>',
    );
  });
});

describe('Ancienne adresse', () => {
  it('la page a quitté /compte/contrat-epicerie, qui redirige pour de bon vers l\'adresse du contrat', async () => {
    expect(existsSync(chemin('src/app/compte/contrat-epicerie'))).toBe(false);
    expect(await nextConfig.redirects()).toContainEqual({
      source: '/compte/contrat-epicerie',
      destination: '/compte/contrats/epicerie',
      permanent: true,
    });
  });
});

describe('Carte de /compte', () => {
  it('s\'intitule « Autres contrats » et ne compte plus deux contrats', () => {
    const carte = lire('src/components/account/ExtraContractsCard.js');
    expect(carte).toContain('<h2 className="account-card-title">Autres contrats</h2>');
    expect(carte).toContain(
      'Des contrats en plus des légumes, chacun avec son producteur. Faites votre demande : une fois acceptée par l’équipe, vous remplissez votre contrat ici.',
    );
  });
  it('un contrat renvoyé en correction mène au formulaire par « Corriger mon contrat »', () => {
    const carte = lire('src/components/account/ExtraContractsCard.js');
    expect(carte).toContain("{item.action === 'REOPENED' && ( <Link href={item.href} className=\"btn btn-primary account-extra-btn\"> Corriger mon contrat <span className=\"sr-only\"> — {item.label}</span> </Link> )}");
  });
});
