/* Le client Prisma de l'API, sur la base de test : un parcours y range ce qu'il
   a écrit. La garde refuse toute base qui ne finit pas par _test. */

import { adresseBaseDeTest } from '../../backend/tests/helpers/baseDeTest.js';

process.env.DATABASE_URL = adresseBaseDeTest();

export const { prisma } = await import('../../backend/src/config/database.js');
