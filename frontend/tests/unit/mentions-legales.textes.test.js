/* Les mentions légales disent ce que fait le code : six droits et la CNIL comme
   les CGU, toutes les finalités, Cloudflare et le producteur parmi les
   destinataires, la durée réelle des messages de contact, et Analytics comme le
   bandeau. Le téléphone de la ferme n'est plus affiché. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const page = readFileSync(
  fileURLToPath(new URL('../../src/app/mentions-legales/page.js', import.meta.url)),
  'utf8'
).replace(/\s+/g, ' ');

describe('Mentions légales', () => {
  it('listent les mêmes droits que les CGU, avec la CNIL et la réserve du contrat en cours', () => {
    expect(page).toContain(
      'vous disposez des droits d&apos;accès, de rectification, d&apos;effacement, de limitation, d&apos;opposition et de portabilité de vos données. L&apos;export de vos données et, hors contrat en cours, la suppression de votre compte se font depuis votre espace adhérent'
    );
    expect(page).toContain('Vous pouvez aussi adresser une réclamation à la CNIL.');
  });

  it('donnent toutes les finalités et nomment le producteur parmi les destinataires', () => {
    expect(page).toContain(
      'servent à gérer votre compte, vos contrats (paniers de légumes et produits des autres fermes partenaires) et leurs règlements, les distributions et les permanences'
    );
    expect(page).toContain('En dehors du producteur, qui reçoit le contrat qui le concerne, et des prestataires nommés sur cette page');
    expect(page).not.toMatch(/jamais transmises|destinées uniquement/);
  });

  it('datent leur dernière mise à jour du 13 décembre 2026', () => {
    expect(page).toContain('<p className="legal-date">Dernière mise à jour : 13 décembre 2026</p>');
  });

  it('ne nomment plus TheMealDB ni Google Translate, que les recettes n\'appellent plus', () => {
    expect(page).not.toMatch(/mealdb|translate/i);
  });

  it('disent où sont les serveurs des hébergeurs et que ces sociétés peuvent traiter les données aux États-Unis', () => {
    expect(page).toContain(
      'Les serveurs de Vercel et de Render sont à Francfort (Allemagne). Ces deux sociétés sont établies aux États-Unis et peuvent y traiter les données du site.'
    );
  });

  it('nomment Cloudflare parmi les services tiers', () => {
    expect(page).toContain('<dt className="def-label-strong">Cloudflare</dt>');
    expect(page).toContain('passent par les serveurs de Cloudflare, Inc.');
  });

  it('gardent cinq ans la preuve des contrats d\'un compte supprimé', () => {
    const texte = page.replace(/&apos;/g, '\'');
    expect(texte).toContain(
      'Preuve des contrats d\'un compte supprimé (nom, courriel, CGU acceptées, contrats et règlements), '
      + 'comptée depuis la suppression ou la fin du dernier contrat si elle est plus tardive </dt> '
      + '<dd className="split-value">5 ans</dd>'
    );
    expect(texte).toContain('<dt className="split-label">Compte supprimé</dt> <dd className="split-value">90 jours</dd>');
  });

  it('font suivre aux données d\'un contrat en cours les délais de la liste', () => {
    expect(page).toContain(
      'Les données liées à un contrat en cours sont conservées le temps de la relation contractuelle, puis suivent les délais ci-dessus.'
    );
  });

  it('ne promettent un an qu\'aux messages de contact lus', () => {
    expect(page).toContain('Message envoyé via le formulaire de contact, une fois lu');
  });

  it('décrivent Analytics comme le bandeau', () => {
    expect(page).not.toMatch(/anonym/i);
    expect(page).toContain('Google LLC reçoit alors un identifiant aléatoire et votre adresse IP');
  });

  it('remplacent le numéro de la ferme par une icône d\'appel nommée', () => {
    expect(page).not.toMatch(/\d{2} \d{2} \d{2} \d{2} \d{2}/);
    expect(page).toContain('aria-label="Appeler Les Trois Parcelles"');
    expect(page).toContain('<Phone size={18} aria-hidden="true" />');
  });
});
