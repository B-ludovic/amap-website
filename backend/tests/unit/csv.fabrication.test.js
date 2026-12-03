/* La fabrique des exports CSV : séparateur lu par un Excel français, cellules
   jamais évaluées comme formules, BOM pour les accents. */

import { describe, it, expect } from 'vitest';
import { escapeCell, toCsv, sendCsv } from '../../src/utils/csv.js';
import { reponseFactice } from '../helpers/expressFactice.js';

describe('Cellule CSV', () => {
  it.each(['=SOMME(A1)', '+33612345678', '-2', '@cmd', '\tx', '\rx'])('force %j en texte', (valeur) => {
    expect(escapeCell(valeur)).toBe(`"'${valeur}"`);
  });

  it('double les guillemets et garde point-virgule et retour à la ligne dans la cellule', () => {
    expect(escapeCell('Dit "bonjour"; puis\npart')).toBe('"Dit ""bonjour""; puis\npart"');
  });

  it('écrit une valeur absente en cellule vide', () => {
    expect([null, undefined].map(escapeCell)).toEqual(['""', '""']);
  });
});

describe('Fichier CSV', () => {
  it('sépare les colonnes par un point-virgule et les lignes par CRLF', () => {
    expect(toCsv(['Nom', 'Prix (€)'], [['Diallo', '612,50'], ['Martin', 3]]))
      .toBe('"Nom";"Prix (€)"\r\n"Diallo";"612,50"\r\n"Martin";"3"');
  });

  it('part en pièce jointe UTF-8, BOM en tête', () => {
    const res = reponseFactice();

    sendCsv(res, 'export.csv', '"a"');

    expect(res.entetes).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="export.csv"',
    });
    expect(res.corps).toBe('﻿"a"');
  });
});
