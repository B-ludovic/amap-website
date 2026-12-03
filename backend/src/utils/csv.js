/* Un tableur évalue toute cellule qui commence par =, +, - ou @, guillemets
   compris : l'apostrophe initiale la force en texte (+33612345678 sortirait
   en #NOM?). */
const escapeCell = (value) => {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;

  return `"${safe.replace(/"/g, '""')}"`;
};

// Point-virgule : Excel réglé en français ouvre le fichier en colonnes au double-clic.
const SEPARATOR = ';';

const toCsv = (header, rows) => [header, ...rows]
  .map((cells) => cells.map(escapeCell).join(SEPARATOR))
  .join('\r\n');

// Le BOM fait lire l'UTF-8 à Excel, qui sinon casse les accents.
const sendCsv = (res, filename, csv) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + csv);
};

export { escapeCell, toCsv, sendCsv };
