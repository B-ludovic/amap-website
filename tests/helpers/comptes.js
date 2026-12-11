/* Des comptes prêts à servir : confirmés, CGU acceptées, mot de passe connu.
   L'inscription elle-même est l'affaire de son propre parcours. */

import { createRequire } from 'node:module';
import { prisma } from './base.js';
import { CGU_VERSION } from '../../backend/src/config/cgu.js';

const bcrypt = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs');

export const MOT_DE_PASSE = 'Parcours-2026-sans-valeur';
const empreinte = bcrypt.hashSync(MOT_DE_PASSE, 8);

export function creerCompte({ email, prenom, nom, role = 'MEMBER' }) {
  return prisma.user.create({
    data: {
      email,
      password: empreinte,
      firstName: prenom,
      lastName: nom,
      role,
      emailVerified: true,
      cguAcceptances: { create: { version: CGU_VERSION } },
    },
  });
}

// Ouvre une session par l'écran de connexion, puis attend la page `vers`.
export async function seConnecter(page, email, vers) {
  await page.goto(`/auth/login?redirect=${encodeURIComponent(vers)}`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(MOT_DE_PASSE);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL(`**${vers}`);
}
