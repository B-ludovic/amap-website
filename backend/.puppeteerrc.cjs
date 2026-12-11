const { join } = require('node:path');

// Chrome rangé dans le projet : Render n'emporte pas le cache du dossier personnel du build jusqu'au serveur.
module.exports = {
  cacheDirectory: join(__dirname, '.cache', 'puppeteer'),
};
