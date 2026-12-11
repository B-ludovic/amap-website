/* L'API des parcours : app.js sur une base *_test à jour de ses migrations,
   sans planificateur. Les identifiants SMTP sont vidés par playwright.config.js. */

import { adresseBaseDeTest, setup as verifierMigrations } from '../../backend/tests/helpers/baseDeTest.js';

adresseBaseDeTest(process.env.DATABASE_URL);
await verifierMigrations();

const { default: app } = await import('../../backend/src/app.js');

const port = Number(process.env.PORT);
app.listen(port, () => console.log(`API des parcours sur http://localhost:${port}`));
