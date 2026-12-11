/* Le relais SMTP : hors production, SMTP_HOST et SMTP_PORT peuvent viser un
   capteur local ; en production, le transport reste sur Brevo quoi qu'il arrive. */

import { describe, it, expect, afterEach, vi } from 'vitest';

// La fabrique d'un module simulé survit à resetModules : les réglages vivent donc ici.
const relais = vi.hoisted(() => ({}));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: ({ host, port }) => {
      Object.assign(relais, { host, port });
      return { sendMail: async () => ({}), verify: async () => true, close: () => {} };
    },
  },
}));
vi.mock('../../src/config/database.js', async () => (await import('../helpers/boiteDEnvoi.js')).fausseBase);

// Le transporteur se fabrique au chargement du service : un chargement neuf par environnement.
const relaisAvec = async (env) => {
  vi.resetModules();
  for (const [nom, valeur] of Object.entries(env)) vi.stubEnv(nom, valeur);
  await import('../../src/services/email.service.js');
  return { ...relais };
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Relais SMTP', () => {
  it('vise le capteur local hors production', async () => {
    expect(await relaisAvec({ NODE_ENV: 'test', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025' }))
      .toEqual({ host: '127.0.0.1', port: 1025 });
  });

  it('reste sur Brevo hors production sans SMTP_HOST', async () => {
    expect(await relaisAvec({ NODE_ENV: 'test', SMTP_HOST: '', SMTP_PORT: '1025' }))
      .toEqual({ host: 'smtp-relay.brevo.com', port: 587 });
  });

  it('ignore SMTP_HOST et SMTP_PORT en production', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await relaisAvec({ NODE_ENV: 'production', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025' }))
      .toEqual({ host: 'smtp-relay.brevo.com', port: 587 });
  });
});
