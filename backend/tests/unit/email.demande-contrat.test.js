/* Les quatre messages d'une demande pour un autre contrat. À l'équipe : qui
   demande quoi et quand, la page du contrat, « Répondre » vers l'adhérent.
   À l'adhérent : à l'étude, acceptée (saison ouverte ou à venir, accord d'une
   saison), saison ouverte pour un accord qui l'attendait, refusée sans motif ;
   rien des notes de l'équipe. */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { viderBoite, viderRegistre, dernierMessage } from '../helpers/boiteDEnvoi.js';
import { demandeContrat } from '../fixtures/destinataires.js';

vi.mock('nodemailer', async () => (await import('../helpers/boiteDEnvoi.js')).fauxNodemailer);
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

const emails = (await import('../../src/services/email.service.js')).default;

const NBSP = '\u00a0';
const SITE = 'https://auxptitspois.test';
const AMAP = 'contact@auxptitspois.test';
const CONTRAT = `«${NBSP}Contrat œufs${NBSP}»`;

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  viderBoite();
  viderRegistre();
});

describe('Nouvelle demande, à la boîte de l\'AMAP', () => {
  it('dit qui demande quel contrat et quand, ouvre la page du contrat, et la réponse va à l\'adhérent', async () => {
    await emails.sendExtraContractRequestNotice(demandeContrat);
    const { to, replyTo, subject, html } = dernierMessage();

    expect(to).toBe(AMAP);
    expect(replyTo).toBe('camille@example.org');
    expect(subject).toBe('[Contrats] Nouvelle demande : Contrat œufs');
    expect(html).toContain(`<p><strong>Camille Renard</strong> demande à rejoindre ${CONTRAT}.</p>`);
    expect(html).toContain('<p><strong>Adhérent :</strong> Camille Renard</p>');
    expect(html).toContain('<a href="mailto:camille@example.org">camille@example.org</a>');
    expect(html).toContain('<p><strong>Reçue le :</strong> 13 décembre 2026 à 21:05</p>');
    expect(html).toContain('<p>Acceptez, mettez à l\'étude ou refusez la demande depuis la page du contrat.</p>');
    expect(html).toContain(`<a href="${SITE}/admin/contrats/oeufs" class="button">Ouvrir les demandes</a>`);
    expect(html).toContain('Message automatique destiné à l\'équipe qui suit les autres contrats. Répondre à cet email écrit directement à l\'adhérent.');
  });

  it('échappe le nom, l\'adresse et le contrat', async () => {
    await emails.sendExtraContractRequestNotice({
      ...demandeContrat,
      user: { firstName: '<b>Camille</b>', lastName: 'R"enard', email: 'c<a>@example.org' },
      contract: { label: 'Œufs & <i>miel</i>', slug: 'oeufs' },
    });
    const { html } = dernierMessage();

    expect(html).toContain('<strong>&lt;b&gt;Camille&lt;/b&gt; R&quot;enard</strong>');
    expect(html).toContain('mailto:c&lt;a&gt;@example.org');
    expect(html).toContain(`«${NBSP}Œufs &amp; &lt;i&gt;miel&lt;/i&gt;${NBSP}»`);
    expect(html).not.toContain('<i>miel</i>');
  });
});

describe('Demande à l\'étude', () => {
  it('rassure sans rien demander', async () => {
    await emails.sendExtraContractRequestInProgress(demandeContrat);
    const { to, subject, html } = dernierMessage();

    expect(to).toBe('camille@example.org');
    expect(subject).toBe('Contrat œufs : votre demande est à l\'étude');
    expect(html).toContain('<p>Bonjour Camille,</p>');
    expect(html).toContain(`<p>Votre demande pour ${CONTRAT} est à l'étude : l'équipe vous répond dès que possible, par email. Vous n'avez aucune démarche à faire.</p>`);
    expect(html).toContain(`<p>Une question ? Écrivez-nous à <a href="mailto:${AMAP}">${AMAP}</a>.</p>`);
    expect(html).toContain('<p>À bientôt,<br>L\'équipe Aux P\'tits Pois</p>');
    expect(html).toContain('Cet email a été envoyé à camille@example.org suite à votre demande.');
  });
});

describe('Demande acceptée', () => {
  it('saison ouverte : la nomme et ouvre le contrat à remplir, pour cette saison seulement', async () => {
    await emails.sendExtraContractRequestApproved(demandeContrat);
    const { subject, html } = dernierMessage();

    expect(subject).toBe('Contrat œufs : votre demande est acceptée');
    expect(html).toContain(`<p>Votre demande pour ${CONTRAT} est acceptée par l'équipe : vous pouvez remplir votre contrat pour <strong>Œufs printemps 2027</strong>.</p>`);
    expect(html).toContain('<p>Choisissez vos produits pour chaque date de livraison depuis votre espace adhérent.</p>');
    expect(html).toContain(`<a href="${SITE}/compte/contrats/oeufs" class="button">Remplir mon contrat</a>`);
    expect(html).toContain('<p>Cet accord vaut pour cette saison. Pour la suivante, vous ferez une nouvelle demande.</p>');
    expect(html).toContain('<p>À très bientôt,<br>L\'équipe Aux P\'tits Pois</p>');
    expect(html).not.toContain('pas encore ouverte');
  });

  it('sans saison ouverte : annonce l\'email et le bouton à l\'ouverture, et ouvre l\'espace', async () => {
    await emails.sendExtraContractRequestApproved({ ...demandeContrat, season: null });
    const { html } = dernierMessage();

    expect(html).toContain(`<p>Votre demande pour ${CONTRAT} est acceptée par l'équipe.</p>`);
    expect(html).toContain(`<p>La saison n'est pas encore ouverte : un email vous préviendra à son ouverture, et le bouton «${NBSP}Remplir mon contrat${NBSP}» apparaîtra alors dans votre espace adhérent.</p>`);
    expect(html).toContain(`<a href="${SITE}/compte" class="button">Ouvrir mon espace</a>`);
    expect(html).toContain('<p>Cet accord vaut pour la prochaine saison. Pour la suivante, vous ferez une nouvelle demande.</p>');
    expect(html).not.toContain('/compte/contrats/');
  });

  it('échappe la saison et protège la page du contrat', async () => {
    await emails.sendExtraContractRequestApproved({
      ...demandeContrat,
      contract: { label: 'Contrat œufs', slug: 'a"b' },
      season: { ...demandeContrat.season, label: '<script>x</script>' },
    });
    const { html } = dernierMessage();

    expect(html).toContain('<strong>&lt;script&gt;x&lt;/script&gt;</strong>');
    expect(html).toContain(`href="${SITE}/compte/contrats/a%22b"`);
  });
});

describe('Saison ouverte, pour un accord qui l\'attendait', () => {
  it('nomme la saison, donne la prochaine livraison et ouvre le contrat à remplir', async () => {
    await emails.sendExtraContractSeasonOpened(demandeContrat, { prochaineLivraison: new Date('2027-06-01T22:00:00.000Z') });
    const { subject, html } = dernierMessage();

    expect(subject).toBe('Contrat œufs : la saison est ouverte');
    expect(html).toContain(`<p>La saison <strong>Œufs printemps 2027</strong> de ${CONTRAT} est ouverte : votre demande ayant été acceptée, vous pouvez remplir votre contrat dès maintenant.</p>`);
    expect(html).toContain('<p>La prochaine livraison a lieu le 2 juin 2027 ; chaque livraison se commande jusqu\'à la veille.</p>');
    expect(html).toContain(`<a href="${SITE}/compte/contrats/oeufs" class="button">Remplir mon contrat</a>`);
    expect(html).toContain('<p>Cet accord vaut pour cette saison. Pour la suivante, vous ferez une nouvelle demande.</p>');
  });

  it('se tait sur la livraison quand aucune n\'est à venir, et échappe la saison', async () => {
    await emails.sendExtraContractSeasonOpened({ ...demandeContrat, season: { ...demandeContrat.season, label: '<b>x</b>' } });
    const { html } = dernierMessage();

    expect(html).toContain('<strong>&lt;b&gt;x&lt;/b&gt;</strong>');
    expect(html).not.toContain('prochaine livraison');
  });
});

describe('Demande refusée', () => {
  it('sans motif, invite à une nouvelle demande', async () => {
    await emails.sendExtraContractRequestRejected({ ...demandeContrat, adminNotes: 'Note interne', season: null });
    const { subject, html } = dernierMessage();

    expect(subject).toBe('Contrat œufs : votre demande n\'a pas été retenue');
    expect(html).toContain(`<p>Votre demande pour ${CONTRAT} n'a pas été retenue.</p>`);
    expect(html).toContain(`<p>Vous pouvez en faire une nouvelle depuis <a href="${SITE}/compte">votre espace adhérent</a>. Une question ? Écrivez-nous à <a href="mailto:${AMAP}">${AMAP}</a>.</p>`);
    expect(html).toContain('<p>L\'équipe Aux P\'tits Pois</p>');
    expect(html).not.toContain('Note interne');
  });
});
