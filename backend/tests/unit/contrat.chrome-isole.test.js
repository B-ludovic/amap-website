/* Le vrai chrome-headless-shell, sans double : un contrat n'exécute aucun script
   et n'appelle aucune adresse, même interne. Sauté sans le binaire : la CI ne le
   télécharge pas (PUPPETEER_SKIP_DOWNLOAD). */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { renderPdf, isolerLaPage } from '../../src/services/contract.service.js';

const chrome = await Promise.resolve()
  .then(() => puppeteer.executablePath({ headless: 'shell' }))
  .catch(() => null);
const chromePresent = Boolean(chrome) && fs.existsSync(chrome);

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe.skipIf(!chromePresent)('Contrat dans le vrai Chrome', () => {
  const appels = [];
  let serveur;
  let adresse;

  beforeAll(async () => {
    serveur = http.createServer((req, res) => {
      appels.push(req.url);
      res.end('x');
    });
    await new Promise((resolve) => serveur.listen(0, '127.0.0.1', resolve));
    adresse = `http://127.0.0.1:${serveur.address().port}`;
  });

  afterAll(async () => {
    serveur.closeAllConnections();
    await new Promise((resolve) => serveur.close(resolve));
  });

  beforeEach(() => {
    appels.length = 0;
  });

  // Un serveur interne joue l'adresse visée ; le script réécrirait le texte.
  const piege = () => `<html><head><link rel="stylesheet" href="${adresse}/style"></head><body>
    <p id="texte">GABARIT</p>
    <img id="logo" src="${LOGO}"><img src="${adresse}/image"><iframe src="${adresse}/cadre"></iframe>
    <script>document.getElementById('texte').textContent = 'SCRIPT';</script>
  </body></html>`;

  it('imprime le contrat sans appeler aucune adresse', async () => {
    const pdf = await renderPdf(piege());

    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(appels).toEqual([]);
  }, 30000);

  it('n\'exécute pas le script du HTML et affiche toujours le logo en data:', async () => {
    const browser = await puppeteer.launch({ headless: 'shell' });
    try {
      const page = (await browser.pages())[0];
      await isolerLaPage(page);
      await page.setContent(piege(), { waitUntil: 'load' });

      const vu = await page.evaluate(() => ({
        texte: document.getElementById('texte').textContent,
        logo: document.getElementById('logo').naturalWidth,
      }));

      expect(vu).toEqual({ texte: 'GABARIT', logo: 1 });
      expect(appels).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 30000);
});
