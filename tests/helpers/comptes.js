/* Des comptes prêts à servir : confirmés, CGU acceptées, mot de passe connu.
   L'inscription elle-même est l'affaire de son propre parcours. */

import { createRequire } from 'node:module';
import { prisma } from './base.js';
import { CGU_VERSION } from '../../backend/src/config/cgu.js';
import { SECRET_DES_JETONS } from './secrets.js';

const exiger = createRequire(new URL('../../backend/package.json', import.meta.url));
const bcrypt = exiger('bcryptjs');
const jwt = exiger('jsonwebtoken');

export const MOT_DE_PASSE = 'Parcours-2026-sans-valeur';
const empreinte = bcrypt.hashSync(MOT_DE_PASSE, 8);

// cgu: false donne un compte d'avant la version en vigueur des CGU.
export function creerCompte({ email, prenom, nom, role = 'MEMBER', cgu = true }) {
  return prisma.user.create({
    data: {
      email,
      password: empreinte,
      firstName: prenom,
      lastName: nom,
      role,
      emailVerified: true,
      ...(cgu && { cguAcceptances: { create: { version: CGU_VERSION } } }),
    },
  });
}

// Remplit et envoie l'écran de connexion déjà ouvert, sans présumer de la réponse.
export async function envoyerConnexion(page, email) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

// Ouvre une session par l'écran de connexion, puis attend la page `vers`.
export async function seConnecter(page, email, vers) {
  await page.goto(`/auth/login?redirect=${encodeURIComponent(vers)}`);
  await envoyerConnexion(page, email);
  await page.waitForURL(`**${vers}`);
}

/* Une session posée en cookie, comme après une connexion, sans passer par
   l'écran : le limiteur de connexion (10 par 15 minutes) ne la compte pas. */
export async function ouvrirSession(contexte, compte) {
  const jeton = jwt.sign({ id: compte.id, tokenVersion: compte.tokenVersion }, SECRET_DES_JETONS);
  await contexte.addCookies([{ name: 'authToken', value: jeton, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
}
