import { defineConfig, devices } from '@playwright/test';
import { adresseBaseDeTest } from './backend/tests/helpers/baseDeTest.js';
import { SECRET_DES_JETONS } from './tests/helpers/secrets.js';

const API = 'http://localhost:4001';
const SITE = 'http://localhost:3001';
const BOITE = 'http://127.0.0.1:8025';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.test.js',
  // Une seule base pour tous les parcours.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: SITE,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Base temporaire : la boîte est vide à chaque lancement.
      command: 'mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025 --disable-version-check',
      url: `${BOITE}/readyz`,
      reuseExistingServer: false,
    },
    {
      command: 'node tests/e2e/serveur-api.js',
      url: `${API}/api/health`,
      // Un serveur déjà ouvert sur ce port pourrait viser une autre base.
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
        PORT: '4001',
        DATABASE_URL: adresseBaseDeTest(),
        FRONTEND_URL: SITE,
        PUBLIC_API_URL: `${API}/api`,
        JWT_SECRET: SECRET_DES_JETONS,
        CONTACT_EMAIL: 'contact@auxptitspois.test',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1025',
        BREVO_SMTP_USER: '',
        BREVO_SMTP_KEY: '',
        BREVO_API_KEY: '',
        BREVO_WEBHOOK_SECRET: 'secret-de-webhook-sans-valeur-hors-de-cette-suite',
        JOBS_SECRET: 'secret-des-jobs-sans-valeur-hors-de-cette-suite',
      },
    },
    {
      command: 'npm run build && npm run start -- --port 3001',
      cwd: 'frontend',
      url: SITE,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        NEXT_DIST_DIR: '.next/e2e',
        NEXT_PUBLIC_API_URL: `${API}/api`,
        NEXT_PUBLIC_CONTACT_EMAIL: 'contact@auxptitspois.test',
        // Site ouvert et sans mesure d'audience, quoi que dise .env.local.
        INVITE_EMAILS: '',
        NEXT_PUBLIC_GA_ID: '',
      },
    },
  ],
});
