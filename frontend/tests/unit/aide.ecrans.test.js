/* Chaque écran du menu d'administration a sa fiche dans la page Aide. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../src/${chemin}`, import.meta.url)), 'utf8');
const chemins = (source) => [...source.matchAll(/path: '(\/admin[^']*)'/g)].map(([, chemin]) => chemin);

const menu = chemins(lire('components/admin/AdminSidebar.js')).filter((chemin) => chemin !== '/admin/aide');
const fiches = new Set(chemins(lire('app/admin/aide/page.js')));

describe('Page Aide de l\'administration', () => {
  it('lit bien les écrans du menu', () => {
    expect(menu).toContain('/admin');
    expect(menu.length).toBeGreaterThan(10);
  });

  it.each(menu)('a une fiche pour %s', (chemin) => {
    expect(fiches.has(chemin)).toBe(true);
  });
});
