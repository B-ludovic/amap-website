/* Lettre d'information : une case décochée à l'inscription, une phrase
   d'information qui distingue le contrat de la lettre, et un espace adhérent
   qui ne parle pas d'un abonnement passé à qui n'en a jamais eu. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lire = (chemin) => readFileSync(new URL(`../../${chemin}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('Formulaire d\'inscription', () => {
  const formulaire = lire('src/components/auth/RegisterForm.js');

  it('la case de la lettre part décochée et suit l\'état du formulaire', () => {
    expect(formulaire).toContain('newsletterOptIn: false, });');
    expect(formulaire).toContain('id="newsletterOptIn" name="newsletterOptIn" className="register-consent-box" checked={formData.newsletterOptIn}');
  });

  it('l\'envoi transmet la case à l\'API', () => {
    expect(formulaire).toContain('const { confirmPassword, cguAccepted, ...rest } = formData;');
    expect(formulaire).toContain('onSubmit({ ...rest, cguVersion: CGU_VERSION })');
  });

  it('le libellé décrit la lettre et la désinscription', () => {
    expect(formulaire).toContain(
      'Je souhaite recevoir la lettre d&apos;information de l&apos;AMAP : le panier de la semaine, les recettes, les nouvelles des producteurs. Je peux me désinscrire à tout moment.',
    );
  });

  it('la phrase d\'information distingue le contrat de la lettre', () => {
    expect(formulaire).toContain(
      'traite vos données pour gérer votre abonnement, organiser les distributions, vous écrire au sujet de votre contrat et, si vous cochez la case, vous envoyer la lettre d&apos;information.',
    );
    expect(formulaire).not.toContain('vous écrire au sujet de l&apos;AMAP');
  });
});

describe('Espace adhérent', () => {
  const compte = lire('src/app/compte/page.js');

  it('dit qu\'on ne reçoit pas la lettre, sans supposer qu\'on l\'a déjà reçue', () => {
    expect(compte).toContain('\'Vous ne recevez pas la lettre d’information de l’AMAP.\'');
    expect(compte).toContain('\'Recevoir la lettre d’information\'');
    expect(compte).not.toMatch(/ne recevez plus la lettre|Recevoir de nouveau la lettre/);
  });
});
