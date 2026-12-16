/* Chaque écran du menu d'administration a sa fiche dans la page Aide, et les deux
   sont rangés par les mêmes familles. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../../src/${chemin}`, import.meta.url)), 'utf8');
const chemins = (source) => [...source.matchAll(/path: '(\/admin[^']*)'/g)].map(([, chemin]) => chemin);

const sourceMenu = lire('components/admin/AdminSidebar.js');
const sourceAide = lire('app/admin/aide/page.js');

const menu = chemins(sourceMenu).filter((chemin) => chemin !== '/admin/aide');
const fiches = new Set(chemins(sourceAide));

// Le tableau de bord et l'Aide sont hors section dans le menu.
const HORS_SECTION = ['/admin', '/admin/aide'];
const familles = (source, cle) => source.split(`${cle}: [`).slice(1)
  .map((bloc) => chemins(bloc).filter((chemin) => !HORS_SECTION.includes(chemin)))
  .filter((famille) => famille.length > 0);

describe('Page Aide de l\'administration', () => {
  it('lit bien les écrans du menu', () => {
    expect(menu).toContain('/admin');
    expect(menu.length).toBeGreaterThan(10);
  });

  it.each(menu)('a une fiche pour %s', (chemin) => {
    expect(fiches.has(chemin)).toBe(true);
  });

  it('range les écrans dans les mêmes familles et le même ordre que le menu', () => {
    const sections = familles(sourceMenu, 'items');
    expect(sections).toHaveLength(5);
    expect(familles(sourceAide, 'screens')).toEqual(sections);
  });
});
